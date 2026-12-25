/** True only in the end-to-end test build; see wxt.config.ts. */
declare const __MIRROR_E2E__: boolean;
/** Where the comparison service is, in the build that tests it. Empty in every other build. */
declare const __MIRROR_BENCH__: string;
/** Whether the model that reads typed questions is in the build; see wxt.config.ts. */
declare const __MIRROR_READER__: boolean;
