// The model that tells what a text is about: BAAI's bge-small-en-v1.5 (MIT). It runs on WebAssembly, because Pi Roam's own
// Node refuses the native code that is usual for this.
import { mkdirSync, rmSync, symlinkSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Tokenizer } from "@huggingface/tokenizers";
import { download } from "./download.mjs";

const BGE = "https://huggingface.co/Xenova/bge-small-en-v1.5/resolve/ea104dacec62c0de699686887e3f920caeb4f3e3";
// Not a dependency: the package is 150 MB, and everyone who installs Loom would get it. It needs
// onnxruntime-common of the same version, so Renovate leaves that one alone.
export const ONNX = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist";

const FILES = [
  { name: "model.onnx", url: `${BGE}/onnx/model_quantized.onnx`, sha256: "6c9c6101a956d62dfb5e7190c538226c0c5bb9cb27b651234b6df063ee7dbfe4" },
  { name: "tokenizer.json", url: `${BGE}/tokenizer.json`, sha256: "d241a60d5e8f04cc1b2b3e9ef7a4921b27bf526d9f6050ab90f9267a1f9e5c66" },
  { name: "tokenizer_config.json", url: `${BGE}/tokenizer_config.json`, sha256: "9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3" },
  { name: "ort.node.min.mjs", url: `${ONNX}/ort.node.min.mjs`, sha256: "9bdb8aaab1d0deabe6f38572ad4d6f8b793bad8a5e184f8aa4fcc0d8cace7810" },
  { name: "ort-wasm-simd-threaded.mjs", url: `${ONNX}/ort-wasm-simd-threaded.mjs`, sha256: "30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3" },
  {
    name: "ort-wasm-simd-threaded.wasm",
    url: `${ONNX}/ort-wasm-simd-threaded.wasm`,
    sha256: "4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d",
  },
];

/** How many numbers a vector has. */
export const SIZE = 384;
/** How many word pieces the model takes at once. */
const LONGEST = 512;
const QUESTION = "Represent this sentence for searching relevant passages: ";
/** More make it faster, but leave less of the computer for everything else. */
const CORES = 4;

/** Loads the model from `folder`, and downloads there what is missing. */
export async function loadModel(folder) {
  await download(folder, FILES);
  linkCommon(folder);
  const ort = await import(pathToFileURL(join(folder, "ort.node.min.mjs")).href);
  ort.env.wasm.numThreads = CORES;
  const json = async (name) => JSON.parse(await readFile(join(folder, name), "utf8"));
  const tokenizer = new Tokenizer(await json("tokenizer.json"), await json("tokenizer_config.json"));
  const session = await ort.InferenceSession.create(await readFile(join(folder, "model.onnx")), { executionProviders: ["wasm"] });
  const vectorOf = async (ids) => {
    const tensor = (values) => new ort.Tensor("int64", BigInt64Array.from(values, BigInt), [1, ids.length]);
    const answer = await session.run({
      input_ids: tensor(ids),
      attention_mask: tensor(ids.map(() => 1)),
      token_type_ids: tensor(ids.map(() => 0)),
    });
    return answer.last_hidden_state.data.slice(0, SIZE);
  };
  const run = async (text) => {
    const [start, ...ids] = tokenizer.encode(text).ids;
    const end = ids.pop();
    const sum = new Float32Array(SIZE);
    // A text full of code can have more word pieces than the model takes: it then gets the average of its parts.
    for (let from = 0; from === 0 || from < ids.length; from += LONGEST - 2)
      (await vectorOf([start, ...ids.slice(from, from + LONGEST - 2), end])).forEach((number, at) => {
        sum[at] += number;
      });
    return sum;
  };
  // The model does one text at a time. A question waits for one piece of a message at most.
  let last = Promise.resolve();
  const inTurn = (text) => {
    const next = last.then(() => run(text));
    last = next.catch(() => {});
    return next;
  };
  return { message: inTurn, question: (text) => inTurn(QUESTION + text) };
}

/** The downloaded runtime imports onnxruntime-common, so it has to find ours from where it is. */
function linkCommon(folder) {
  const name = "node_modules/onnxruntime-common";
  const ours = fileURLToPath(import.meta.resolve("onnxruntime-common"));
  const link = join(folder, name);
  mkdirSync(dirname(link), { recursive: true });
  rmSync(link, { recursive: true, force: true });
  symlinkSync(ours.slice(0, ours.lastIndexOf("onnxruntime-common") + "onnxruntime-common".length), link, "junction");
}
