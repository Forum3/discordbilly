import { Plugin } from "@elizaos/core";
import { getBets } from "./actions/getBets";
import { betProvider } from "./providers/bets.provider";
export * as actions from "./actions";

export const getBetsPlugin: Plugin = {
    name: "getBets",
    description: "plugin for fetching betting opportunities",
    actions: [getBets],
    evaluators: [],
    providers: [betProvider],
};

export default getBetsPlugin;
