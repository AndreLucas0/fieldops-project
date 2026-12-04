// O projeto web não tem @types/node; só `process.env` é usado pelos testes.
declare const process: { env: Record<string, string | undefined> };
