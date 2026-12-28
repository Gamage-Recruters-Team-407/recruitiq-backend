import "dotenv/config";
import app from "./app";
import { connectDB } from "./config/database";

const PORT = Number(process.env.PORT || 5000);

const startServer = async (): Promise<void> => {
  try {
    await connectDB();

    app.listen(PORT, "127.0.0.1", () => {
      console.log(`RecruitIQ API running on port ${PORT}`);
    });
  }    catch (error) {
    console.error("MongoDB connection failed!");

    if (error instanceof Error) {
      console.error("Error name:", error.name);
      console.error("Error message:", error.message);
    }

    process.exit(1);
  }
};

startServer();

import dev21Routes from "./routes/dev21.routes"; // DEV-21 Interview Scorecards & Questions
app.use("/api", dev21Routes);                    // DEV-21 routes mounted under /api