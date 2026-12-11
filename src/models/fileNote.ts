// Plain words on which model files LMZH can use, shown wherever model folders are chosen.
export const MODEL_FILES_NOTE = 'LMZH runs .gguf model files, for example from Hugging Face. '
  + 'Big models split into parts (name-00001-of-00003.gguf) are fine: keep all the parts together in one folder. '
  + 'Other formats (.safetensors, .bin, .pt) must be converted to .gguf first (picture models for Images may also be .safetensors). '
  + 'Files with "mmproj" in the name are picture add-ons, not models.';

export const COLIBRI_FILES_NOTE = 'Colibri is for giant mixture-of-experts models (names like 235B-A22B, or marked MoE) that '
  + 'are bigger than your graphics card and system memory together, about 40 GB with a 16 GB card and 32 GB memory. '
  + 'Anything smaller belongs on the Models page, which is much faster. Colibri takes .gguf files (split parts are fine: '
  + 'keep them together in this folder); Prepare turns each one into a .colibri folder that links to the files, with no copy. '
  + 'It reads the rarely used experts from the drive, so a fast NVMe drive helps; expect a few words a second.';
