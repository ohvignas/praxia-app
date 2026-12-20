# Praxia Document Tools

This directory is populated locally by:

```bash
pnpm --filter @praxia/desktop provision:document-runtime
```

The generated runtime contains Docling, MarkItDown, and a pdftotext launcher for the desktop RAG document ingestion pipeline. Runtime files are intentionally ignored because the environment is large and machine-specific; production packaging copies them into `dist-runtime/document-tools` with `prepare:document-runtime`.
