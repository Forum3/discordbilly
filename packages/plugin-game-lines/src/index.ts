import { Plugin } from "@elizaos/core";
import { getGameLinesAction } from "./actions/getGameLines";
import { gameLinesProvider } from "@elizaos/game-lines-provider";

export const gameLinesPlugin: Plugin = {
    name: "gameLines",
    description:
        "Plugin for fetching NBA game lines (spreads, totals, moneylines)",
    actions: [getGameLinesAction],
    providers: [gameLinesProvider],
    services: [],
    clients: [],
};
