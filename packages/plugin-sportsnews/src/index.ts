import { Plugin } from "@elizaos/core";
import { getSportsNews } from "./actions/index.ts";
import { sportsNewsProvider } from "./providers/sports.provider.ts";
export * as actions from "./actions";

export const sportsNewsPlugin: Plugin = {
    name: "sportsnews",
    description: "plugin for sports news",
    actions: [getSportsNews],
    evaluators: [],
    providers: [sportsNewsProvider],
};

export default sportsNewsPlugin;
