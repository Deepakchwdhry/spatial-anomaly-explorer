"""PubMed lookup + biological-context tagging for DE genes."""
from __future__ import annotations

import os
import re
from functools import lru_cache

from Bio import Entrez, Medline

Entrez.email = os.getenv("ENTREZ_EMAIL", "you@example.com")  # set yours: export ENTREZ_EMAIL=...
if os.getenv("NCBI_API_KEY"):
    Entrez.api_key = os.environ["NCBI_API_KEY"]

CONCEPTS = {
    "Neuronal function": ["neuron", "synap", "axon", "neurotransmi", "nervous system"],
    "Myelination": ["myelin", "oligodendrocyte", "white matter", "demyelinat"],
    "Inflammation": ["inflammat", "immune", "cytokine", "macrophage", "microglia"],
    "Cell proliferation": ["proliferat", "cell cycle", "tumor", "cancer", "growth"],
    "Cell signaling": ["signaling", "signalling", "receptor", "pathway", "kinase"],
    "Metabolism": ["metabol", "glycoly", "mitochond", "glucose", "energy"],
    "Lipid metabolism": ["lipid", "cholesterol", "fatty acid", "lipoprotein", "prostaglandin"],
    "Oxidative stress": ["oxidative", "reactive oxygen", "antioxidant", "redox"],
    "Astrocyte / glia": ["astrocyte", "glia", "gfap", "blood-brain"],
    "Cell structure": ["cytoskelet", "actin", "membrane", "adhesion", "extracellular matrix"],
}
_scibert = None


def _sci_scores(sentences):
    """Optional semantic scoring (USE_SCIBERT=1). Needs torch + transformers."""
    global _scibert
    import torch
    from sklearn.metrics.pairwise import cosine_similarity
    from transformers import AutoModel, AutoTokenizer
    if _scibert is None:
        n = "allenai/scibert_scivocab_uncased"
        _scibert = (AutoTokenizer.from_pretrained(n), AutoModel.from_pretrained(n).eval())
    tok, mdl = _scibert

    def emb(t):
        with torch.no_grad():
            return mdl(**tok(t, return_tensors="pt", truncation=True, max_length=512)).last_hidden_state.mean(1)[0].numpy()

    C = {c: emb(c + " " + " ".join(k)) for c, k in CONCEPTS.items()}
    tot = {c: 0.0 for c in CONCEPTS}
    for s in sentences:
        e = emb(s).reshape(1, -1)
        for c, v in C.items():
            tot[c] += max(0.0, float(cosine_similarity(e, v.reshape(1, -1))[0, 0]))
    return tot


def _kw_scores(sentences):
    tot = {c: 0.0 for c in CONCEPTS}
    for s in sentences:
        low = s.lower()
        for c, kws in CONCEPTS.items():
            tot[c] += sum(low.count(k) for k in kws)
    return tot


@lru_cache(maxsize=256)
def lookup(gene: str, context: str = "", n: int = 5) -> dict:
    def search(ctx):
        term = f'("{gene}"[Title/Abstract]) AND (mouse OR murine)' + (f" AND ({ctx})" if ctx else "")
        h = Entrez.esearch(db="pubmed", term=term, retmax=n, sort="relevance")
        ids = Entrez.read(h)["IdList"]
        h.close()
        return ids

    ids = search(context) or (search("") if context else [])
    if not ids:
        return dict(gene=gene, papers=[], concepts=[])
    h = Entrez.efetch(db="pubmed", id=ids, rettype="medline", retmode="text")
    recs = list(Medline.parse(h))
    h.close()

    pat = re.compile(rf"\b{re.escape(gene)}\b", re.I)
    papers, all_sents = [], []
    for r in recs:
        sents = [s for s in re.split(r"(?<=[.!?])\s+", r.get("AB", "")) if pat.search(s)]
        all_sents += sents
        papers.append(dict(pmid=r.get("PMID"), title=r.get("TI", ""), sentences=sents[:3]))
    use_sci = os.getenv("USE_SCIBERT") == "1" and bool(all_sents)
    tot = _sci_scores(all_sents) if use_sci else _kw_scores(all_sents)
    z = sum(tot.values()) or 1.0
    concepts = sorted(({"name": c, "share": v / z} for c, v in tot.items() if v > 0), key=lambda d: -d["share"])[:5]
    return dict(gene=gene, papers=papers, concepts=concepts, backend="scibert" if use_sci else "keywords")
