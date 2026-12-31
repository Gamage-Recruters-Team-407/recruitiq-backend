// DEV-08 | cv-management | malware scan (SRS FR-CND-001)
// Uses a ClamAV daemon (clamd) when CLAMAV_HOST is set. Without it the scan is
// reported as NOT_CONFIGURED, and production refuses uploads.
import net from "node:net";
import { AppError } from "../../utils/errors";
import type { CvScanStatus } from "./cv-management.types";

function clamdScan(buffer: Buffer, host: string, port: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    let reply = "";
    socket.setTimeout(15_000);
    socket.on("connect", () => {
      socket.write("zINSTREAM\0");
      const chunkSize = 64 * 1024;
      for (let i = 0; i < buffer.length; i += chunkSize) {
        const chunk = buffer.subarray(i, i + chunkSize);
        const len = Buffer.alloc(4);
        len.writeUInt32BE(chunk.length, 0);
        socket.write(len);
        socket.write(chunk);
      }
      socket.write(Buffer.alloc(4)); // zero-length chunk = end of stream
    });
    socket.on("data", (d) => (reply += d.toString()));
    socket.on("end", () => resolve(reply.replace(/\0/g, "").trim()));
    socket.on("timeout", () => {
      socket.destroy();
      reject(new Error("ClamAV scan timed out"));
    });
    socket.on("error", reject);
  });
}

export async function scanForMalware(buffer: Buffer): Promise<CvScanStatus> {
  const host = process.env.CLAMAV_HOST?.trim();
  if (!host) {
    if (process.env.NODE_ENV === "production") {
      throw new AppError("File scanning is not available right now. Please try again later.", 503, "SCAN_UNAVAILABLE");
    }
    return "NOT_CONFIGURED";
  }

  let reply: string;
  try {
    reply = await clamdScan(buffer, host, Number(process.env.CLAMAV_PORT) || 3310);
  } catch {
    throw new AppError("File scanning is not available right now. Please try again later.", 503, "SCAN_UNAVAILABLE");
  }
  if (reply.endsWith("OK")) return "CLEAN";
  if (reply.includes("FOUND")) {
    throw new AppError("This file failed our security scan and was not saved.", 422, "MALWARE_DETECTED");
  }
  throw new AppError("File scanning is not available right now. Please try again later.", 503, "SCAN_UNAVAILABLE");
}