import { stripCpp } from "../cpp/strip.js";

/** Eight digits starting with 2 (e.g. 23120xxx), also inside an identifier; not a hex constant. */
const STUDENT_ID = /(?<!\d)(?<!0[xX][0-9a-fA-F']*)2\d{7}(?!\d)/g;

/**
 * Strips comments and student ids from C++ source code before it goes to the model.
 * Line numbers are preserved. String literals are kept: a name a student writes inside one is
 * still sent, because blanking literals would hide code the constraints may be about.
 */
export function stripCodeForModel(sourceCode: string): string {
  return stripCpp(sourceCode, "keep")
    .map((line) => line.replace(STUDENT_ID, "[STUDENT_ID]"))
    .join("\n");
}
