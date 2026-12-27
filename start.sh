#!/bin/bash
# start.sh — Launch both backend (FastAPI) and frontend (Vite) dev servers
# Run from project root: bash start.sh

set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"

echo "🚀 Starting Spatial Anomaly Explorer v2.0..."
echo ""

# Check Python
if ! python3 -c "import scanpy" 2>/dev/null; then
  echo "⚠️  Installing Python dependencies..."
  python3 -m pip install -r "$ROOT/requirements.txt" -q
fi

# Start FastAPI backend in background
echo "🔧 Starting FastAPI backend on http://localhost:8000 ..."
cd "$ROOT"
python3 -m uvicorn backend.main:app --reload --port 8000 &
BACKEND_PID=$!

# Start Vite frontend dev server
echo "🎨 Starting Vite frontend on http://localhost:5173 ..."
cd "$ROOT/frontend"
npm run dev &
FRONTEND_PID=$!

echo ""
echo "✅ Both servers running!"
echo "   Frontend:  http://localhost:5173"
echo "   Backend:   http://localhost:8000"
echo "   API docs:  http://localhost:8000/docs"
echo ""
echo "Press Ctrl+C to stop both servers."

# Wait and clean up on exit
trap "kill $BACKEND_PID $FRONTEND_PID 2>/dev/null; echo 'Servers stopped.'" EXIT
wait
