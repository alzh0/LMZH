// The picture models Discover offers (Images, beta). Each is a "kit": every file one picture model needs
// (the model, its text reader, its VAE), each from its maker's or a well-known converter's Hugging Face
// repository, pinned to one commit and checked against its fixed size and SHA-256 after download.
//
// Only models whose files are openly downloadable are offered. A model whose maker asks people to
// accept its license on Hugging Face first (a "gated" model) is listed with a link to that page and is
// never downloaded by LMZH, not even from a copy someone else uploaded: LMZH never works around a gate.
const fs = require('node:fs');
const path = require('node:path');

const APACHE = { id: 'apache-2.0', name: 'Apache 2.0', summary: 'Free, including commercial use' };
const OPENRAIL = { id: 'openrail++', name: 'CreativeML Open RAIL++-M', summary: 'Free, with a list of uses that are not allowed' };
const MIT = { id: 'mit', name: 'MIT', summary: 'Free, including commercial use' };
const CC_BY = { id: 'cc-by-4.0', name: 'CC BY 4.0', summary: 'Free, including commercial use, crediting its author (Philip Hofmann)' };
const FLUX_NC = { id: 'flux-non-commercial', name: 'FLUX Non-Commercial License', summary: 'Non-commercial only' };

const part = (role, repo, rev, file, size, sha256, license, owner, saveAs = path.posix.basename(file)) =>
  ({ role, repo, rev, file, size, sha256, license, owner, saveAs });

// The parts shared by several kits.
const QWEN3_4B_INSTRUCT_Q8 = part('text', 'unsloth/Qwen3-4B-Instruct-2507-GGUF', 'a06e946bb6b655725eafa393f4a9745d460374c9', 'Qwen3-4B-Instruct-2507-Q8_0.gguf', 4280405600, '391c1e410fd9f4cf2de2b510273b56a84c19ce18f4fa3bfb3774031dac4ef068', APACHE, 'Qwen (Alibaba), converted by Unsloth');
const QWEN3_4B_INSTRUCT_Q4 = part('text', 'unsloth/Qwen3-4B-Instruct-2507-GGUF', 'a06e946bb6b655725eafa393f4a9745d460374c9', 'Qwen3-4B-Instruct-2507-Q4_K_M.gguf', 2497281120, '3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597', APACHE, 'Qwen (Alibaba), converted by Unsloth');
const QWEN3_4B_Q8 = part('text', 'unsloth/Qwen3-4B-GGUF', '22c9fc8a8c7700b76a1789366280a6a5a1ad1120', 'Qwen3-4B-Q8_0.gguf', 4280405792, 'eed555233267a33c7e8ee31682762cc7751b3f6d224039086e0e846f05fffa5d', APACHE, 'Qwen (Alibaba), converted by Unsloth');
const QWEN3_4B_Q4 = part('text', 'unsloth/Qwen3-4B-GGUF', '22c9fc8a8c7700b76a1789366280a6a5a1ad1120', 'Qwen3-4B-Q4_K_M.gguf', 2497281312, 'f6f851777709861056efcdad3af01da38b31223a3ba26e61a4f8bf3a2195813a', APACHE, 'Qwen (Alibaba), converted by Unsloth');
// The VAEs come from the model makers' own repositories, where they are open under Apache 2.0 (the copies
// the engine's guide points to sit in gated or non-commercial repositories).
const ZIMAGE_VAE = part('vae', 'Tongyi-MAI/Z-Image-Turbo', 'f332072aa78be7aecdf3ee76d5c247082da564a6', 'vae/diffusion_pytorch_model.safetensors', 167666902, 'f5b59a26851551b67ae1fe58d32e76486e1e812def4696a4bea97f16604d40a3', APACHE, 'Tongyi-MAI (Alibaba)', 'vae/diffusion_pytorch_model.safetensors');
const KLEIN_VAE = part('vae', 'black-forest-labs/FLUX.2-klein-4B', 'e7b7dc27f91deacad38e78976d1f2b499d76a294', 'vae/diffusion_pytorch_model.safetensors', 168120878, 'ca70d2202afe6415bdbcb8793ba8cd99fd159cfe6192381504d6c4d3036e0f04', APACHE, 'Black Forest Labs', 'vae/diffusion_pytorch_model.safetensors');

const KITS = [
  {
    id: 'flux2-klein-4b', family: 'flux2-klein-4b', label: 'FLUX.2 [klein] 4B', maker: 'Black Forest Labs',
    blurb: 'Fast: a picture in a few seconds. Follows prompts closely and writes short text well.',
    license: APACHE, commercial: true,
    versions: [
      { id: 'q8', label: 'Full quality', folder: 'FLUX.2 [klein] 4B', parts: [
        part('model', 'leejet/FLUX.2-klein-4B-GGUF', '3b1f5a9dc3abb32238b053aeb3d823c30afdacbd', 'flux-2-klein-4b-Q8_0.gguf', 4300629440, '0bba6951258ec8f92d51114a8fa13e66828297bfff58a738f52729b3ef66fa28', APACHE, 'Black Forest Labs, converted by leejet'),
        QWEN3_4B_Q8, KLEIN_VAE] },
      { id: 'q4', label: 'Smaller', folder: 'FLUX.2 [klein] 4B (smaller)', parts: [
        part('model', 'leejet/FLUX.2-klein-4B-GGUF', '3b1f5a9dc3abb32238b053aeb3d823c30afdacbd', 'flux-2-klein-4b-Q4_0.gguf', 2460378560, 'd1023499ef3f2f82ff7c50e6778495195c1b6cc34835741778868428111f9ff4', APACHE, 'Black Forest Labs, converted by leejet'),
        QWEN3_4B_Q4, KLEIN_VAE] },
    ],
  },
  {
    id: 'z-image-turbo', family: 'z-image', label: 'Z-Image Turbo', maker: 'Tongyi-MAI (Alibaba)',
    blurb: 'Strong photos and text inside pictures, in 8 steps.',
    license: APACHE, commercial: true,
    versions: [
      { id: 'q8', label: 'Full quality', folder: 'Z-Image Turbo', parts: [
        part('model', 'leejet/Z-Image-Turbo-GGUF', 'c61c0e422dc8b541b7548cf33a4ef8302b0f8085', 'z_image_turbo-Q8_0.gguf', 6577440704, 'df1c5baa86d1398c979495a6072dbcee79444fdb884a2445582ba0769c44e9a1', APACHE, 'Tongyi-MAI (Alibaba), converted by leejet'),
        QWEN3_4B_INSTRUCT_Q8, ZIMAGE_VAE] },
      { id: 'q4', label: 'Smaller', folder: 'Z-Image Turbo (smaller)', parts: [
        part('model', 'leejet/Z-Image-Turbo-GGUF', 'c61c0e422dc8b541b7548cf33a4ef8302b0f8085', 'z_image_turbo-Q4_K.gguf', 3864250304, '14b375ab4f226bc5378f68f37e899ef3c2242b8541e61e2bc1aff40976086fbd', APACHE, 'Tongyi-MAI (Alibaba), converted by leejet'),
        QWEN3_4B_INSTRUCT_Q4, ZIMAGE_VAE] },
    ],
  },
  {
    id: 'sdxl', family: 'sdxl', label: 'SDXL 1.0', maker: 'Stability AI',
    blurb: 'An older, well-known model with thousands of styles made for it. Has an "Avoid" box.',
    license: OPENRAIL, commercial: true,
    rules: 'Its license lists uses that are not allowed (for example harming people, deceiving people, or breaking the law), and those rules travel with the model and with what you make.',
    versions: [
      { id: 'base', label: 'Base', folder: 'SDXL 1.0', parts: [
        part('model', 'stabilityai/stable-diffusion-xl-base-1.0', '462165984030d82259a11f4367a4eed129e94a7b', 'sd_xl_base_1.0.safetensors', 6938078334, '31e35c80fc4829d14f90153f4c74cd59c90b779f6afe05a74cd6120b893f7e5b', OPENRAIL, 'Stability AI'),
        part('vae', 'madebyollin/sdxl-vae-fp16-fix', '207b116dae70ace3637169f1ddd2434b91b3a8cd', 'sdxl_vae.safetensors', 334641162, '235745af8d86bf4a4c1b5b4f529868b37019a10f7c0b2e79ad0abca3a22bc6e1', MIT, 'madebyollin'),
      ] },
    ],
  },
  {
    id: 'upscaler-nomos2', family: 'upscaler', label: '4x upscaler (Nomos2)', maker: 'Philip Hofmann (Phhofm)',
    blurb: 'Makes a finished picture 2 or 4 times bigger and sharper, in a few seconds. Works with every picture model.',
    license: CC_BY, commercial: true, upscaler: true,
    versions: [
      { id: 'mosr', label: 'Upscaler', folder: 'Upscalers', parts: [
        part('upscaler', 'Phips/4xNomos2_hq_mosr', 'f547232980f4a67ffb08bbf71d47f5d355c72a23', '4xNomos2_hq_mosr.safetensors', 8593400, 'f2ddd71b9734c20eb86d9fbbed5635f51b5c58497ed076a64c74854547fde3a7', CC_BY, 'Philip Hofmann (Phhofm)'),
      ] },
    ],
  },
  {
    id: 'flux2-klein-9b', family: 'flux2-klein-9b', label: 'FLUX.2 [klein] 9B', maker: 'Black Forest Labs',
    blurb: 'A bigger, sharper FLUX.2 [klein].',
    license: FLUX_NC, commercial: false,
    // Its maker asks people to accept the license on Hugging Face first: LMZH only links to that page.
    gated: { page: 'https://huggingface.co/black-forest-labs/FLUX.2-klein-9B',
      note: 'Its maker asks you to accept the FLUX Non-Commercial License on Hugging Face before downloading, so LMZH does not download it. Accept it there, download the model, its Qwen3 8B text reader and the FLUX.2 VAE into one folder inside a model folder, and Images finds it.' },
    versions: [],
  },
];

const total = (v) => v.parts.reduce((a, p) => a + p.size, 0);

/** Every kit as the window sees it (the parts' sizes, owners and licenses; no download addresses). */
function list() {
  return KITS.map((k) => ({
    id: k.id, family: k.family, label: k.label, maker: k.maker, blurb: k.blurb, license: k.license, commercial: k.commercial,
    rules: k.rules || '', gated: k.gated || null,
    versions: k.versions.map((v) => ({ id: v.id, label: v.label, size: total(v),
      parts: v.parts.map((p) => ({ role: p.role, file: path.posix.basename(p.file), repo: p.repo, owner: p.owner, size: p.size, license: p.license })) })),
  }));
}

/** The kit version `kitId`/`versionId` with its parts (download addresses included; main process only). */
function find(kitId, versionId) {
  const k = KITS.find((x) => x.id === kitId);
  const v = k && k.versions.find((x) => x.id === versionId);
  if (!k || !v) throw new Error('That picture model is not in the list.');
  return { kit: k, version: v };
}

/**
 * How well a kit version fits this PC: { level: 'fits' | 'partly' | 'slow' | 'no', needBytes }.
 * The engine streams what does not fit on the card from system memory at almost the same speed (measured
 * with a 6 GB budget), so "partly" still runs well; "slow" means the processor does the work.
 */
function fit(sizeBytes, hw) {
  const GB = 1024 ** 3;
  const need = sizeBytes + 1.5 * GB; // the working memory for a 1024 × 1024 picture
  const card = (hw?.gpu?.totalMB || 0) * 1048576;
  const ram = (hw?.ram?.totalMB || 0) * 1048576;
  if (!card) return { level: need <= ram - 4 * GB ? 'slow' : 'no', needBytes: need };
  if (need <= card - 0.5 * GB) return { level: 'fits', needBytes: need };
  if (need <= card + ram - 6 * GB) return { level: 'partly', needBytes: need };
  return { level: 'no', needBytes: need };
}

/** True when every part of this version is already in `dir` with its full size. */
function presentIn(dir, versionParts) {
  return versionParts.every((p) => { try { return fs.statSync(path.join(dir, ...p.saveAs.split('/'))).size === p.size; } catch { return false; } });
}

module.exports = { KITS, list, find, fit, presentIn, total };
