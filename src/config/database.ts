import mongoose from "mongoose";
import dns from "node:dns";

export const connectDB = async (): Promise<void> => {
  const uri = process.env.MONGODB_URI;

  if (!uri) {
    throw new Error("MONGODB_URI is missing");
  }

  // Optional custom DNS configuration
  const dnsServers = process.env.DNS_SERVERS;

  if (dnsServers) {
    dns.setServers(
      dnsServers.split(",").map((server) => server.trim())
    );

    console.log("Custom DNS configured successfully");
  }

  await mongoose.connect(uri, {
    dbName: process.env.MONGODB_DB_NAME || "recruitiq_dev",
    maxPoolSize: 5,
    serverSelectionTimeoutMS: 10000,
  });

  console.log("MongoDB connected successfully");
  console.log("Database:", mongoose.connection.name);
};