"""
ingest.py
---------
Loads health resource documents, chunks them into retrievable pieces,
and stores them in a local ChromaDB vector store.

Run this script once (or whenever your source documents change):
    python ingest.py

Supported source formats: .txt, .pdf, .md

Dependencies:
    pip install chromadb sentence-transformers pypdf langchain-community langchain-text-splitters
"""

import os
import sys
import hashlib
import chromadb
from chromadb.config import Settings
from pathlib import Path

# LangChain document loaders and splitter
from langchain_community.document_loaders import TextLoader, PyPDFLoader
from langchain_text_splitters import RecursiveCharacterTextSplitter

# Local embedding model — runs entirely offline, no API key needed
# all-MiniLM-L6-v2 is fast, small, and accurate enough for medical text retrieval
from sentence_transformers import SentenceTransformer

# ─────────────────────────────────────────────
# CONFIGURATION
# ─────────────────────────────────────────────

# Directory where your source health documents live
DOCS_DIR = Path("./health_resources")

# Where ChromaDB stores its local database files
CHROMA_DB_DIR = Path("./chroma_db")

# ChromaDB collection name
COLLECTION_NAME = "campuscare_health_knowledge"

# Embedding model — runs locally, no external calls
EMBEDDING_MODEL = "all-MiniLM-L6-v2"

# Chunking parameters
# Smaller chunks = more precise retrieval; larger = more context per chunk
CHUNK_SIZE = 600        # characters per chunk
CHUNK_OVERLAP = 100     # overlap between chunks to preserve context across splits

# ─────────────────────────────────────────────
# EMBEDDING WRAPPER
# ChromaDB expects an embedding function object
# ─────────────────────────────────────────────

class LocalEmbeddingFunction:
    """
    Wraps SentenceTransformer so ChromaDB can call it directly.
    Runs entirely locally — no data leaves your machine.
    """
    def __init__(self, model_name: str):
        print(f"Loading embedding model: {model_name}")
        self.model = SentenceTransformer(model_name)

    def __call__(self, input: list[str]) -> list[list[float]]:
        embeddings = self.model.encode(input, show_progress_bar=False)
        return embeddings.tolist()

    def embed_query(self, input: list[str]) -> list[list[float]]:
        return self.__call__(input)

    def embed_documents(self, input: list[str]) -> list[list[float]]:
        return self.__call__(input)

    def name(self) -> str:
        return "local_sentence_transformer"


# ─────────────────────────────────────────────
# DOCUMENT LOADING
# ─────────────────────────────────────────────

def load_documents(docs_dir: Path) -> list:
    """
    Walks the health_resources directory and loads all supported file types.
    Returns a flat list of LangChain Document objects.
    """
    if not docs_dir.exists():
        print(f"[ERROR] Documents directory not found: {docs_dir}")
        print("Create a ./health_resources folder and add your .txt, .pdf, or .md files.")
        sys.exit(1)

    documents = []
    supported_extensions = {".txt", ".pdf", ".md"}
    found_files = list(docs_dir.rglob("*"))

    if not any(f.suffix in supported_extensions for f in found_files if f.is_file()):
        print("[WARNING] No supported documents found in health_resources/")
        print("Add .txt, .pdf, or .md files to continue.")
        return documents

    for file_path in found_files:
        if not file_path.is_file() or file_path.suffix not in supported_extensions:
            continue

        print(f"  Loading: {file_path.name}")
        try:
            if file_path.suffix == ".pdf":
                loader = PyPDFLoader(str(file_path))
            elif file_path.suffix == ".md":
                loader = TextLoader(str(file_path), encoding="utf-8")
            else:
                loader = TextLoader(str(file_path), encoding="utf-8")

            docs = loader.load()

            # Tag each document with its source file for traceability
            for doc in docs:
                doc.metadata["source_file"] = file_path.name
                doc.metadata["source_type"] = file_path.suffix.lstrip(".")

            documents.extend(docs)

        except Exception as e:
            print(f"  [WARNING] Could not load {file_path.name}: {e}")

    print(f"\nLoaded {len(documents)} document pages/sections from {docs_dir}")
    return documents


# ─────────────────────────────────────────────
# CHUNKING
# ─────────────────────────────────────────────

def chunk_documents(documents: list) -> list:
    """
    Splits documents into smaller, overlapping chunks for retrieval.
    RecursiveCharacterTextSplitter tries to split on paragraph/sentence
    boundaries before falling back to character-level splitting.
    """
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=CHUNK_SIZE,
        chunk_overlap=CHUNK_OVERLAP,
        separators=["\n\n", "\n", ". ", " ", ""],  # prefer natural boundaries
    )

    chunks = splitter.split_documents(documents)
    print(f"Split into {len(chunks)} chunks (size={CHUNK_SIZE}, overlap={CHUNK_OVERLAP})")
    return chunks


# ─────────────────────────────────────────────
# VECTOR STORE INGESTION
# ─────────────────────────────────────────────

def ingest_to_chroma(chunks: list, embedding_fn: LocalEmbeddingFunction) -> chromadb.Collection:
    """
    Embeds chunks and upserts them into ChromaDB.
    Uses content hashing as IDs so re-running ingest doesn't create duplicates.
    """
    # Persistent client stores the DB to disk
    client = chromadb.PersistentClient(
        path=str(CHROMA_DB_DIR),
        settings=Settings(anonymized_telemetry=False),  # no telemetry for health data
    )

    # Get or create the collection with our local embedding function
    collection = client.get_or_create_collection(
        name=COLLECTION_NAME,
        embedding_function=embedding_fn,
        metadata={"hnsw:space": "cosine"},  # cosine similarity for semantic search
    )

    texts = []
    metadatas = []
    ids = []

    for chunk in chunks:
        text = chunk.page_content.strip()
        if not text:
            continue

        # Stable ID based on content hash — prevents duplicate ingestion
        chunk_id = hashlib.md5(text.encode()).hexdigest()

        texts.append(text)
        metadatas.append({
            "source_file": chunk.metadata.get("source_file", "unknown"),
            "source_type": chunk.metadata.get("source_type", "unknown"),
            "page": str(chunk.metadata.get("page", 0)),
        })
        ids.append(chunk_id)

    if not texts:
        print("[WARNING] No text content to ingest.")
        return collection

    # Upsert in batches of 100 to avoid memory issues with large corpora
    batch_size = 100
    total_upserted = 0

    for i in range(0, len(texts), batch_size):
        batch_texts = texts[i:i + batch_size]
        batch_meta = metadatas[i:i + batch_size]
        batch_ids = ids[i:i + batch_size]

        collection.upsert(
            documents=batch_texts,
            metadatas=batch_meta,
            ids=batch_ids,
        )
        total_upserted += len(batch_texts)
        print(f"  Upserted {total_upserted}/{len(texts)} chunks...")

    print(f"\nIngestion complete. Collection '{COLLECTION_NAME}' now has {collection.count()} total chunks.")
    return collection


# ─────────────────────────────────────────────
# RETRIEVAL HELPER
# Used by main.py at query time — not part of ingest, but lives here
# for easy import so ChromaDB setup is centralized
# ─────────────────────────────────────────────

def get_retriever(n_results: int = 4) -> callable:
    """
    Returns a retrieval function pre-configured with the ChromaDB collection.
    Call this once at app startup in main.py, then reuse the returned function.

    Usage in main.py:
        retrieve = get_retriever()
        chunks = retrieve("I have a sore throat and fever")
    """
    embedding_fn = LocalEmbeddingFunction(EMBEDDING_MODEL)

    client = chromadb.PersistentClient(
        path=str(CHROMA_DB_DIR),
        settings=Settings(anonymized_telemetry=False),
    )

    collection = client.get_or_create_collection(
        name=COLLECTION_NAME,
        embedding_function=embedding_fn,
        metadata={"hnsw:space": "cosine"},
    )

    def retrieve(query: str) -> list[str]:
        """
        Queries ChromaDB for the most relevant chunks.
        Returns a list of text strings ready to inject into a prompt.
        """
        if collection.count() == 0:
            print("[WARNING] ChromaDB collection is empty. Run ingest.py first.")
            return []

        results = collection.query(
            query_texts=[query],
            n_results=min(n_results, collection.count()),
            include=["documents", "metadatas", "distances"],
        )

        chunks = []
        for doc, meta, dist in zip(
            results["documents"][0],
            results["metadatas"][0],
            results["distances"][0],
        ):
            # Filter out very low-relevance results (cosine distance > 0.6)
            if dist < 0.6:
                source = meta.get("source_file", "unknown source")
                chunks.append(f"[Source: {source}]\n{doc}")

        return chunks

    return retrieve


# ─────────────────────────────────────────────
# MAIN — run as script to ingest documents
# ─────────────────────────────────────────────

if __name__ == "__main__":
    print("=" * 50)
    print("CampusCare RAG Ingestion Pipeline")
    print("=" * 50)
    print(f"\nDocument source: {DOCS_DIR.resolve()}")
    print(f"ChromaDB output: {CHROMA_DB_DIR.resolve()}\n")

    embedding_fn = LocalEmbeddingFunction(EMBEDDING_MODEL)
    raw_docs = load_documents(DOCS_DIR)

    if not raw_docs:
        sys.exit(0)

    chunks = chunk_documents(raw_docs)
    ingest_to_chroma(chunks, embedding_fn)

    print("\nDone. You can now start the FastAPI server with: uvicorn main:app --reload")