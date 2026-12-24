# TypeSpec is the source of the API contract

The scaffold described the API with hand-written Zod schemas in `shared/`, which gave types and runtime validation without code generation. We are moving to TypeSpec as the single source of the contract: the course this project follows expects a contract written before the code, and TypeSpec also produces an OpenAPI document that does not depend on our TypeScript stack. The price is a generation step; we accept it now while the API has a single route.

## Considered Options

- **Hand-written Zod in `shared/`**: what the scaffold had. Simpler, but the contract exists only as TypeScript code.
- **TypeSpec next to hand-written Zod**: rejected, because two descriptions of one API drift apart.
