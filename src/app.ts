import express from "express";
import helmet from "helmet";
import cors from "cors";
import router from "./routes";

const app = express();
app.use(helmet());
app.use(cors({ origin: process.env.FRONTEND_URL || "http://localhost:3000", credentials: true }));
app.use(express.json({ limit: "1mb" }));
app.use("/api", router);
export default app;