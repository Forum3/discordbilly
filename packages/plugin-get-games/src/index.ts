import { Plugin } from "@elizaos/core";
import { getGames } from "./actions/index.ts";
import { gamesProvider } from "./providers/games.provider.ts";
export * as actions from "./actions";

export const getGamesPlugin: Plugin = {
    name: "getGames",
    description: "plugin for fetching games andschedules",
    actions: [getGames],
    evaluators: [],
    providers: [gamesProvider],
};

export default getGamesPlugin;
