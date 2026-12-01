import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { unzipSync } from "fflate";
import dictionary from "../src/modules/japanese-reading/dictionary.json" with {
	type: "json",
};

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const destination = join(root, "public", "dictionaries", "sudachi");
const release = `sudachi-dictionary-${dictionary.version}`;
const archiveUrl = `https://github.com/WorksApplications/SudachiDict/releases/download/v${dictionary.version}/${release}-core.zip`;
const license = "LICENSE-2.0.txt";
const legal = "LEGAL";
const wasmLicense = "sudachi-wasm-LICENSE-2.0.txt";
const sourceDictionary = "system_core.dic";
const outDictionary = join(
	destination,
	`system_core-${dictionary.version}.dic.gz`,
);
const outputFiles = [
	outDictionary,
	...[license, legal, wasmLicense].map((name) => join(destination, name)),
];
const present = await Promise.all(
	outputFiles.map((file) => stat(file).catch(() => undefined)),
);
if (present.every((info) => info?.isFile() && info.size > 0)) {
	console.log(`SudachiDict Core ${dictionary.version} is ready.`);
	process.exit(0);
}

function verify(bytes, expected, name) {
	const hash = createHash("sha256").update(bytes).digest("hex");
	if (hash !== expected) throw new Error(`Unexpected SHA-256 for ${name}`);
}

async function downloadArchive(url) {
	try {
		// curl honors the host's proxy settings for GitHub release redirects.
		const { stdout } = await promisify(execFile)(
			process.platform === "win32" ? "curl.exe" : "curl",
			[
				"--fail",
				"--silent",
				"--show-error",
				"--location",
				"--max-time",
				"180",
				url,
			],
			{ encoding: "buffer", maxBuffer: 128 * 1024 * 1024, windowsHide: true },
		);
		return stdout;
	} catch (error) {
		if (error.code !== "ENOENT") throw error;
		const response = await fetch(url, { signal: AbortSignal.timeout(180_000) });
		if (!response.ok) {
			throw new Error(`SudachiDict download failed (HTTP ${response.status})`);
		}
		return new Uint8Array(await response.arrayBuffer());
	}
}

console.log(`Preparing SudachiDict Core ${dictionary.version}…`);
const archive = await downloadArchive(archiveUrl);
verify(archive, dictionary.archiveSha256, "SudachiDict archive");

const entries = [sourceDictionary, license, legal].map(
	(name) => `${release}/${name}`,
);
const files = unzipSync(archive, {
	filter: ({ name }) => entries.includes(name),
});
const [data, licenseText, legalText] = entries.map((key) => files[key]);
if (!data || !licenseText || !legalText) {
	throw new Error("SudachiDict archive is missing dictionary or license files");
}
verify(data, dictionary.dictionarySha256, sourceDictionary);

await mkdir(destination, { recursive: true });
const temporaryDictionary = `${outDictionary}.${process.pid}.tmp`;
try {
	const compressed = await promisify(gzip)(data);
	await Promise.all([
		writeFile(join(destination, license), licenseText),
		writeFile(join(destination, legal), legalText),
		copyFile(
			join(root, "src", "modules", "japanese-reading", "wasm", license),
			join(destination, wasmLicense),
		),
		writeFile(temporaryDictionary, compressed),
	]);
	await rename(temporaryDictionary, outDictionary);
} finally {
	await rm(temporaryDictionary, { force: true });
}
console.log(`SudachiDict Core ${dictionary.version} is ready.`);
