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

from langchain_community.document_loaders import TextLoader, PyPDFLoader
from langchain_text_splitters import RecursiveCharacterTextSplitter
from sentence_transformers import SentenceTransformer

# ─────────────────────────────────────────────
# CONFIGURATION
# ─────────────────────────────────────────────

DOCS_DIR = Path("./health_resources")
CHROMA_DB_DIR = Path("./chroma_db")
COLLECTION_NAME = "campuscare_health_knowledge"
EMBEDDING_MODEL = "all-MiniLM-L6-v2"

CHUNK_SIZE = 600
CHUNK_OVERLAP = 100

# ─────────────────────────────────────────────
# EMBEDDING WRAPPER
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
            else:
                loader = TextLoader(str(file_path), encoding="utf-8")

            docs = loader.load()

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
    """
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=CHUNK_SIZE,
        chunk_overlap=CHUNK_OVERLAP,
        separators=["\n\n", "\n", ". ", " ", ""],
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
    client = chromadb.PersistentClient(
        path=str(CHROMA_DB_DIR),
        settings=Settings(anonymized_telemetry=False),
    )

    collection = client.get_or_create_collection(
        name=COLLECTION_NAME,
        embedding_function=embedding_fn,
        metadata={"hnsw:space": "cosine"},
    )

    texts = []
    metadatas = []
    ids = []

    for chunk in chunks:
        text = chunk.page_content.strip()
        if not text:
            continue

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

    batch_size = 100
    total_upserted = 0

    for i in range(0, len(texts), batch_size):
        collection.upsert(
            documents=texts[i:i + batch_size],
            metadatas=metadatas[i:i + batch_size],
            ids=ids[i:i + batch_size],
        )
        total_upserted += len(texts[i:i + batch_size])
        print(f"  Upserted {total_upserted}/{len(texts)} chunks...")

    print(f"\nIngestion complete. Collection '{COLLECTION_NAME}' now has {collection.count()} total chunks.")
    return collection


# ─────────────────────────────────────────────
# RETRIEVAL HELPER
# Used by main.py at query time.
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