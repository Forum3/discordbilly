import { Plugin } from "@elizaos/core";
import { getSportsNewsAction } from "./actions/getSportsNews";
import { getScoresAction } from "./actions/getScores";
import { getTeamStatsAction } from "./actions/getTeamStats";

export * as actions from "./actions";

export const getSportsPlugin: Plugin = {
    name: "get-sports",
    description: "Sports news and scores plugin for Eliza",
    actions: [getSportsNewsAction, getScoresAction, getTeamStatsAction],
    evaluators: [],
    providers: [],
};
export default getSportsPlugin;
