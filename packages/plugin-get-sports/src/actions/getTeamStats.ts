import { composeContext, elizaLogger } from "@elizaos/core";
import { generateMessageResponse } from "@elizaos/core";
import {
    Action,
    HandlerCallback,
    IAgentRuntime,
    Memory,
    ModelClass,
    State,
} from "@elizaos/core";
import { validateSportsConfig } from "../environment";
import { createSportsService } from "../services";

export const getTeamStatsAction: Action = {
    name: "GET_TEAM_STATS",
    similes: ["TEAM_STATISTICS", "TEAM_INFO", "TEAM_RECORD"],
    description: "Get statistics and information about a sports team",
    validate: async (runtime: IAgentRuntime) => {
        await validateSportsConfig(runtime);
        return true;
    },
    handler: async (
        runtime: IAgentRuntime,
        message: Memory,
        state: State,
        _options: { [key: string]: unknown },
        callback: HandlerCallback
    ) => {
        if (!state) {
            state = (await runtime.composeState(message)) as State;
        }
        state = await runtime.updateRecentMessageState(state);

        // Extract team name from message
        const teamContext = composeContext({
            state,
            template: `Extract the team name and sport from the message.
            Response format:
            {
                "team": "team name",
                "sport": "sport name"
            }`,
        });

        const content = await generateMessageResponse({
            runtime,
            context: teamContext,
            modelClass: ModelClass.SMALL,
        });

        if (
            !content?.team ||
            !content?.sport ||
            typeof content.team !== "string" ||
            typeof content.sport !== "string"
        ) {
            callback({
                text: "Please specify a valid team and sport.",
                content: { error: "Invalid team or sport specified" },
            });
            return false;
        }

        const config = await validateSportsConfig(runtime);
        const sportsService = createSportsService(
            config.SPORTS_API_KEY,
            config.NEWS_API_KEY
        );

        try {
            // Note: You'll need to implement this method in your services
            const teamStats = await sportsService.getTeamStats(
                content.team,
                content.sport
            );
            elizaLogger.success(
                `Successfully fetched stats for ${content.team}`
            );

            if (callback) {
                const statsSummary = `
                    Team: ${teamStats.name}
                    Record: ${teamStats.wins}-${teamStats.losses}
                    ${teamStats.rank ? `Rank: ${teamStats.rank}` : ""}
                    ${
                        teamStats.conference
                            ? `Conference: ${teamStats.conference}`
                            : ""
                    }
                    ${
                        teamStats.division
                            ? `Division: ${teamStats.division}`
                            : ""
                    }
                `.trim();

                callback({
                    text: statsSummary,
                    content: teamStats,
                });

                return true;
            }
        } catch (error) {
            elizaLogger.error("Error in GET_TEAM_STATS handler:", error);

            callback({
                text: `Error fetching team stats: ${error.message}`,
                content: { error: error.message },
            });

            return false;
        }

        return;
    },
    examples: [], // Add relevant examples similar to other actions
} as Action;
