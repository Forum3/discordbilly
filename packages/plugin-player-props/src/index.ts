import { Plugin } from "@elizaos/core";
import { getPlayerPropsAction } from "./actions/getPlayerProps";
import { playerPropsProvider } from "@elizaos/player-props-provider";

export const playerPropsPlugin: Plugin = {
    name: "playerProps",
    description: "Plugin for fetching NBA player props",
    actions: [getPlayerPropsAction],
    providers: [playerPropsProvider]
};