import { Plugin } from "@elizaos/core";
import { getBets } from "./actions/index.ts";
import { betProvider } from "./providers/bets.provider.ts";
export * as actions from "./actions";

export const getBetsPlugin: Plugin = {
    name: "getBets",
    description: "plugin for fetching betting opportunities",
    actions: [getBets],
    evaluators: [],
    providers: [betProvider],
};

export default getBetsPlugin;
