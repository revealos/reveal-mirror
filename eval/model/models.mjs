// Language models tried against the questions. Each is pinned to one revision, and every file to its
// size and SHA-256 hash. Weights are 4-bit, with half-precision arithmetic unless `dtype`
// says otherwise; text parts only.
export const MODELS = {
  'qwen-2b': {
    id: 'onnx-community/Qwen3.5-2B-ONNX-OPT',
    revision: 'ed446636739bf426e73c5a00714fd8e010d36c21',
    kind: 'Qwen3_5ForCausalLM',
    files: {
      'chat_template.jinja': [
        7755,
        '273d8e0e683b885071fb17e08d71e5f2a5ddfb5309756181681de4f5a1822d80',
      ],
      'config.json': [2993, 'b028de63b0ed8b37107acaaf1475d40d6d4feb5721153674e7d1d0bdbfd0f258'],
      'generation_config.json': [
        248,
        'dc0cbe66543f310896469b7b1448af792f403293a1080baaf04d586c57b23e48',
      ],
      'onnx/decoder_model_merged_q4f16.onnx': [
        707377,
        'c567d4d34dc97185e85bb40c9c30d6f73133858b1f8a32b90166b7fea4b653bf',
      ],
      'onnx/decoder_model_merged_q4f16.onnx_data': [
        1088892928,
        '06dd7841f90e5c4ecc029193a29478750ae9dcbfeaf8cfb223cf8b69cc5666d6',
      ],
      'onnx/embed_tokens_q4f16.onnx': [
        1064,
        '802a072ff21f540eda7f343aa71dbb0354c8859caaf34f09b3bf8117725d7de8',
      ],
      'onnx/embed_tokens_q4f16.onnx_data': [
        294010880,
        '650aa8eb39b7404ca2c908d78243c82b6fd88321feeb8fca175745806c6b3a81',
      ],
      'tokenizer.json': [
        19226111,
        '89da80cc6689bef4d90cc1028249436975ffb0814618f1d93c65310e05801a9b',
      ],
      'tokenizer_config.json': [
        10069,
        '5dcac2c1306b11d1e18ec4c024a174bded2ca3178ce87b0aa590711696407f3d',
      ],
    },
  },
  'qwen-4b': {
    id: 'onnx-community/Qwen3.5-4B-ONNX-OPT',
    revision: 'bb072268d0912bdc5cf4f41c8c6f53a03fd68624',
    kind: 'Qwen3_5ForCausalLM',
    files: {
      'chat_template.jinja': [
        7756,
        'a4aee8afcf2e0711942cf848899be66016f8d14a889ff9ede07bca099c28f715',
      ],
      'config.json': [3198, 'c6f9834460177e3821e035900320fa24bd11ad1c9f14bfe2e78e4398e38c4937'],
      'generation_config.json': [
        248,
        'dc0cbe66543f310896469b7b1448af792f403293a1080baaf04d586c57b23e48',
      ],
      'onnx/decoder_model_merged_q4f16.onnx': [
        933554,
        '8f159924389ced435ff445b9aaf1604d7de7756961299568f106990415bedcbb',
      ],
      'onnx/decoder_model_merged_q4f16.onnx_data': [
        2065635328,
        '83a2b12931978d2a3577f1f1a19e7ec42b87a760e87567dd26313fd933dcddd3',
      ],
      'onnx/decoder_model_merged_q4f16.onnx_data_1': [
        367513600,
        'fc1bb145d8839272a87c71e0cb4d34832a0d7bb4de06ab4fb74fea1aa6ddf7e5',
      ],
      'onnx/embed_tokens_q4f16.onnx': [
        1064,
        '0e5fe965e5575b6428b7dea82661ed09bf7abadf29450c279e46e8113745110e',
      ],
      'onnx/embed_tokens_q4f16.onnx_data': [
        367513600,
        'fc1bb145d8839272a87c71e0cb4d34832a0d7bb4de06ab4fb74fea1aa6ddf7e5',
      ],
      'tokenizer.json': [
        19226111,
        '89da80cc6689bef4d90cc1028249436975ffb0814618f1d93c65310e05801a9b',
      ],
      'tokenizer_config.json': [
        10070,
        '2653056d02b8cf4452fa17e0048ec1d1504a2650d719ea0f928e0d216921f993',
      ],
    },
  },
  'granite-350m': {
    id: 'onnx-community/granite-4.0-350m-ONNX-web',
    revision: '62fc8f345c8aed0e1a28f856dc7e79b4cdb55cae',
    kind: 'GraniteMoeHybridForCausalLM',
    keeps: true,
    files: {
      'chat_template.jinja': [
        6418,
        '9524df67b77a7b25a2dfee898f75b316a157eb9d855b51e32aeac79d7c8a83ce',
      ],
      'config.json': [2018, '714a51cfcfcf3860a941d3551eb5a47c4f70ddf6ccb37f410517e1b135e865c2'],
      'generation_config.json': [
        147,
        '4a5e80bbcf4116a96b385e0af3ff94b03a7393d424a1201cb1f974e9ffc2e1da',
      ],
      'onnx/model_q4f16.onnx': [
        274549,
        '45f09bdd73e9e485f5780ba0ff3f24071a3dfb7d12d09b2467fa5cdac45682a5',
      ],
      'onnx/model_q4f16.onnx_data': [
        350210048,
        'f6760446f26cd76f2acbfe1c9568fb1c6ff2d14d815cc93f746b7544c340e5ea',
      ],
      'tokenizer.json': [
        4131199,
        'ea076a8bccab905484daa97acc7021a915fe30c1ad48fa85bd4b82a5d1ceb797',
      ],
      'tokenizer_config.json': [
        24747,
        '36d15e9ab9ed50ac434fcfd2620b829615c80d745f36a98f2454620a3fc395c5',
      ],
    },
  },
  'granite-1b': {
    id: 'onnx-community/granite-4.0-1b-ONNX-web',
    revision: 'd65b1a480bfab70bc828208d7903cf9de4bdfaa1',
    kind: 'GraniteMoeHybridForCausalLM',
    keeps: true,
    // Its half-precision weights give nothing but one repeated character on Intel graphics.
    dtype: 'q4',
    files: {
      'chat_template.jinja': [
        6418,
        '9524df67b77a7b25a2dfee898f75b316a157eb9d855b51e32aeac79d7c8a83ce',
      ],
      'config.json': [2223, '2ae0a65763d6c57d5d8d2b24c21517056863d891a231f437657ddfa68c1d8dae'],
      'generation_config.json': [
        147,
        '4a5e80bbcf4116a96b385e0af3ff94b03a7393d424a1201cb1f974e9ffc2e1da',
      ],
      'onnx/model_q4.onnx': [
        389658,
        '4e125c4855f430c70581f457d6d5d21803dca366b628cf8931b9708c480e0523',
      ],
      'onnx/model_q4.onnx_data': [
        1781145600,
        '3d32a0c75d82304bacf353b2c531e2dbb958e51286cfb426123e6d4918a9a92c',
      ],
      'tokenizer.json': [
        4131199,
        'ea076a8bccab905484daa97acc7021a915fe30c1ad48fa85bd4b82a5d1ceb797',
      ],
      'tokenizer_config.json': [
        24747,
        '36d15e9ab9ed50ac434fcfd2620b829615c80d745f36a98f2454620a3fc395c5',
      ],
    },
  },
};
