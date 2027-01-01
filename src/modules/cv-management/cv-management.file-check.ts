// DEV-08 | cv-management | file checks (SRS FR-CND-001)
// The file name and the browser's MIME type can't be trusted, so the real type
// is read from the file's own bytes.
import { AppError } from "../../utils/errors";
import { CV_MAX_FILE_BYTES, type CvFileType } from "./cv-management.types";

const PDF_MAGIC = Buffer.from("%PDF-");
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const OLE_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]); // old Office / encrypted Office files

function startsWith(buf: Buffer, magic: Buffer): boolean {
  return buf.length >= magic.length && buf.subarray(0, magic.length).equals(magic);
}

/** Returns the real file type, or throws an AppError the frontend understands. */
export function checkCvFile(buffer: Buffer, fileName: string): CvFileType {
  if (!buffer || buffer.length === 0) {
    throw new AppError("This file is empty. Try saving it again and re-uploading.", 422, "FILE_EMPTY_OR_CORRUPT");
  }
  if (buffer.length > CV_MAX_FILE_BYTES) {
    throw new AppError("This file is bigger than 10 MB.", 413, "FILE_TOO_LARGE");
  }

  const lowerName = fileName.toLowerCase();

  if (startsWith(buffer, PDF_MAGIC)) {
    // A complete PDF ends with an %%EOF marker near the end of the file
    const tail = buffer.subarray(Math.max(0, buffer.length - 2048)).toString("latin1");
    if (!tail.includes("%%EOF")) {
      throw new AppError("We couldn't open this PDF. It may be damaged. Try saving it again.", 422, "FILE_EMPTY_OR_CORRUPT");
    }
    // Password-protected PDFs carry an /Encrypt entry in their trailer
    if (buffer.toString("latin1").includes("/Encrypt")) {
      throw new AppError(
        "This PDF is password-protected. Remove the password and upload it again, or upload a DOCX version.",
        422,
        "PASSWORD_PROTECTED"
      );
    }
    return "PDF";
  }

  if (startsWith(buffer, ZIP_MAGIC)) {
    // A Word document is a zip that contains word/document.xml
    if (!buffer.includes(Buffer.from("word/document.xml"))) {
      throw new AppError(`"${fileName}" isn't a Word (DOCX) file. Please choose a PDF or DOCX.`, 415, "UNSUPPORTED_FILE_TYPE");
    }
    return "DOCX";
  }

  if (startsWith(buffer, OLE_MAGIC)) {
    // Password-protected .docx files are saved in the old OLE format
    if (lowerName.endsWith(".docx")) {
      throw new AppError("This Word file is password-protected. Remove the password and upload it again.", 422, "PASSWORD_PROTECTED");
    }
    throw new AppError("Old .doc files aren't supported. Save it as PDF or DOCX and try again.", 415, "UNSUPPORTED_FILE_TYPE");
  }

  throw new AppError(`"${fileName}" isn't a PDF or DOCX. Please choose another file.`, 415, "UNSUPPORTED_FILE_TYPE");
}

/** Keeps only a safe display name (no folders, no control characters). */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() || "cv";
  return base.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 255) || "cv";
}