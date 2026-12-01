# Architecture diagrams

Two views of the SRCA web system:

- [System architecture](srca-architecture.md) — clients, AWS edge and compute, PostgreSQL, and external services.
- [Level-1 data flow](srca-dfd.md) — logical movement between external entities, processes, and data stores.

![SRCA system architecture](srca-architecture.svg)

![SRCA Level-1 data flow](srca-dfd.svg)

Both are based on `IS-Junior-Core-3-5/Intex` at `origin/main` (`0723d17`, 30 Nov 2026). The AWS layout is the target deployment described in the root `README.md`; the app is not deployed yet. The data flow diagram is logical: the data stores are one PostgreSQL database split by responsibility.

## Files

| File | Purpose |
|---|---|
| `srca-architecture.svg` / `.png` | Standalone system architecture diagram |
| `srca-architecture.md` | Architecture diagram plus key points |
| `srca-architecture.mmd` | Mermaid source |
| `srca-dfd.svg` / `.png` | Standalone Level-1 data flow diagram |
| `srca-dfd.md` | Data flow diagram, data dictionary, and flow notes |
| `srca-dfd.mmd` | Mermaid source for Level 1 |
| `srca-dfd-context.mmd` | Mermaid source for the Level-0 context view |
| `srca-dfd.dot` | Graphviz source for the rendered SVG/PNG |
