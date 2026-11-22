import { app } from "./app";

const port = Number(process.env.PORT) || 4000;
const hostname = process.env.HOST || "0.0.0.0";

app.listen({ port, hostname });

console.log(`🦊 Elysia is running at http://${hostname}:${port}`);
