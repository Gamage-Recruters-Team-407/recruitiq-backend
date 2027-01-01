import path from "node:path";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, { NextFunction, Request, Response } from "express";
import helmet from "helmet";
import { errorHandler } from "./middlewares/error.middleware";
import { internalEvaluationsRouter } from "./modules/evaluations/evaluations.routes";
import { JobServiceError } from "./modules/jobs/jobs.service";
import router from "./routes";

const app = express();

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);
app.use(
  cors({
    origin: process.env.FRONTEND_URL || "http://localhost:3000",
    credentials: true,
  })
);
app.use(cookieParser());
app.use(express.json({ limit: "1mb" }));
app.use("/uploads", express.static(path.resolve(process.cwd(), "uploads")));

app.use("/api", router);
app.use("/internal", internalEvaluationsRouter);

app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (err instanceof JobServiceError) {
    return res.status(err.statusCode).json({
      code: err.code,
      message: err.message,
    });
  }
  return errorHandler(err, req, res, next);
});

export default app;
