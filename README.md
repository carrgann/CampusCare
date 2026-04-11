# CampusCare

A comprehensive health resource chatbot for university campuses, featuring Retrieval-Augmented Generation (RAG), emergency triage, PHI de-identification, and multimodal support (text + images).

## Features

- **RAG-Powered Responses**: Semantic search over campus health resources using ChromaDB and Sentence Transformers
- **Emergency Triage**: LLM-based assessment for urgent medical situations
- **PHI De-identification**: Automatic scrubbing of personal health information using spaCy NER
- **Multimodal Support**: Image analysis for visual triage using LLaVA
- **Doctor Visit Scripting**: Generates structured questions for medical appointments
- **Local-First**: Runs entirely offline with no external API dependencies

## Architecture

- **Frontend**: Next.js 15 with TypeScript, Tailwind CSS
- **Backend**: FastAPI with Python 3.11+
- **Vector Store**: ChromaDB with local embeddings (all-MiniLM-L6-v2)
- **LLM**: Ollama with gemma4:e2b for text, LLaVA for images
- **Document Processing**: LangChain for loading and chunking PDFs, text, and markdown

## Prerequisites

- **Node.js** 18+ and npm/yarn/pnpm
- **Python** 3.11+
- **Ollama** (for local LLM inference)
- **Git** for cloning the repository

## Quick Start

### 1. Clone and Setup

```bash
git clone https://github.com/carrgann/CampusCare.git
cd CampusCare
```

### 2. Backend Setup

```bash
# Navigate to backend directory
cd backend

# Create Python virtual environment (recommended)
python -m venv venv
# On Windows:
venv\Scripts\activate
# On macOS/Linux:
# source venv/bin/activate

# Install Python dependencies
pip install chromadb sentence-transformers pypdf langchain-community langchain-text-splitters fastapi uvicorn python-multipart ollama pillow spacy

# Download spaCy language model for PHI de-identification
python -m spacy download en_core_web_sm

# Install and setup Ollama models
# Download from https://ollama.ai/download
ollama pull gemma4:e2b
ollama pull llava

# Ingest health documents into vector database
python ingest.py
```

### 3. Frontend Setup

```bash
# From project root (not backend directory)
cd ..

# Install Node.js dependencies
npm install
# or
yarn install
# or
pnpm install
```

### 4. Run the Application

```bash
# Terminal 1: Start backend API (from backend directory)
cd backend
python -m uvicorn main:app --reload

# Terminal 2: Start frontend (from project root)
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) to access the CampusCare interface.

## Detailed Setup Instructions

### Backend Dependencies

The backend requires several Python packages. Install them in this order:

```bash
# Core dependencies
pip install fastapi uvicorn python-multipart
pip install chromadb sentence-transformers
pip install langchain-community langchain-text-splitters pypdf
pip install ollama pillow spacy

# NLP model for PHI scrubbing
python -m spacy download en_core_web_sm

# Ollama models (requires Ollama installed)
ollama pull gemma4:e2b  # For text generation and triage
ollama pull llava     # For image analysis
```

### Document Ingestion

Before running the API, ingest the health resources:

```bash
cd backend
python ingest.py
```

This will:
- Load documents from `backend/health_resources/`
- Split them into chunks (600 chars with 100 char overlap)
- Generate embeddings using Sentence Transformers
- Store in ChromaDB vector database

Supported formats: `.txt`, `.pdf`, `.md`

### API Endpoints

Once running, the API is available at `http://127.0.0.1:8000`

- **Interactive Docs**: `http://127.0.0.1:8000/docs`
- **Health Check**: `GET /health`
- **Chat**: `POST /chat` (text queries)
- **Image Triage**: `POST /triage-image` (multipart form with image)

### Frontend Development

```bash
# Install dependencies
npm install

# Start development server
npm run dev

# Build for production
npm run build

# Start production server
npm start
```

## Configuration

### Backend Configuration (backend/ingest.py)

- `DOCS_DIR`: Path to health resource documents (default: `./health_resources`)
- `CHROMA_DB_DIR`: ChromaDB storage location (default: `./chroma_db`)
- `CHUNK_SIZE`: Text chunk size in characters (default: 600)
- `CHUNK_OVERLAP`: Overlap between chunks (default: 100)
- `EMBEDDING_MODEL`: Sentence Transformer model (default: `all-MiniLM-L6-v2`)

### Environment Variables

Create a `.env` file in the backend directory for custom configurations:

```bash
OLLAMA_BASE_URL=http://localhost:11434
CHROMA_DB_PATH=./chroma_db
HEALTH_DOCS_PATH=./health_resources
```

## Troubleshooting

### Common Issues

**"Module not found" errors:**
- Ensure you're in the correct directory (`cd backend` for Python commands)
- Activate virtual environment: `venv\Scripts\activate` (Windows)
- Reinstall dependencies: `pip install -r requirements.txt` (if you create one)

**Ollama connection issues:**
- Verify Ollama is running: `ollama list`
- Check models are downloaded: `ollama pull gemma4:e2b`
- Ensure Ollama is accessible at `http://localhost:11434`

**Document ingestion fails:**
- Check file permissions on `health_resources/` directory
- Verify supported file formats (.txt, .pdf, .md)
- Ensure PDF files are not corrupted

**Frontend build errors:**
- Clear node_modules: `rm -rf node_modules && npm install`
- Check Node.js version: `node --version` (should be 18+)

**API connection issues:**
- Backend must be running on port 8000
- Check CORS settings in FastAPI
- Verify frontend is making requests to correct URL

### Performance Tips

- **First run**: Document ingestion may take several minutes due to model downloads
- **Memory usage**: all-MiniLM-L6-v2 requires ~90MB RAM
- **Storage**: ChromaDB stores vectors on disk; monitor `chroma_db/` size
- **Concurrent users**: Single instance supports ~10 concurrent requests

## Project Structure

```
campus-care/
├── app/                    # Next.js frontend
│   ├── CampusCare.tsx
│   ├── globals.css
│   ├── layout.tsx
│   └── page.tsx
├── backend/                # FastAPI backend
│   ├── main.py            # API server
│   ├── ingest.py          # Document ingestion
│   ├── prompt.py          # LLM prompts
│   ├── health_resources/  # Source documents
│   └── chroma_db/         # Vector database
├── public/                 # Static assets
├── package.json           # Frontend dependencies
├── tsconfig.json          # TypeScript config
└── README.md
```

## Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature-name`
3. Make changes and test thoroughly
4. Submit a pull request

## License

This project is licensed under the MIT License - see the LICENSE file for details.

## Acknowledgments

- Built with [Next.js](https://nextjs.org/), [FastAPI](https://fastapi.tiangolo.com/), [LangChain](https://langchain.com/), and [Ollama](https://ollama.ai/)
- Health resources adapted from UNC Campus Health Services and Grimes College Health Handbook
