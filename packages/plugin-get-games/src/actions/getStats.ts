import { elizaLogger } from "@elizaos/core";
import {
    Action,
    ActionExample,
    HandlerCallback,
    IAgentRuntime,
    Memory,
    State,
} from "@elizaos/core";
import { generatePerplexitySearch } from "../generation";
import { getStatsExamples } from "../examples";

// Helper function to format individual game stats in a casual style
// Helper function to format individual game stats in a casual style
function formatGameStats(statsText: string): string {
    console.log("Raw statsText:", statsText);

    // Regex to match player stats in the form "Name - points, rebounds, assists, etc."
    const playerStatsRegex =
        /(\w+\s\w+)\s*-\s*(\d+\.\d+) points per game.*?(\d+\.\d+) rebounds per game.*?(\d+\.\d+) assists per game/g;
    // Regex to capture team stats
    const teamStatsRegex =
        /Points per game: (\d+\.\d+).*?Rebounds per game: (\d+\.\d+).*?Assists per game: (\d+\.\d+)/;

    let match;
    const formattedStats = [];

    // Extract team stats
    const teamStatsMatch = teamStatsRegex.exec(statsText);
    if (teamStatsMatch) {
        const points = teamStatsMatch[1];
        const rebounds = teamStatsMatch[2];
        const assists = teamStatsMatch[3];
        formattedStats.push(
            `🏀 Team Stats:\nPoints per game: ${points}\nRebounds per game: ${rebounds}\nAssists per game: ${assists}`
        );
    }

    // Extract player stats
    while ((match = playerStatsRegex.exec(statsText)) !== null) {
        const player = match[1]; // Player name
        const points = match[2];
        const rebounds = match[3];
        const assists = match[4];
        formattedStats.push(
            `🏀 Player Stats:\n- ${player}: ${points} points, ${rebounds} rebounds, ${assists} assists`
        );
    }

    if (!formattedStats.length) {
        return statsText;
    }

    return formattedStats.join("\n");
}

export const getStats: Action = {
    name: "GET_STATS",
    similes: [
        "GET_STATS",
        "STATS",
        "GAME_STATS",
        "PLAYER_PERFORMANCE",
        "SPORTS_STATS",
        "GAME_STATS_DETAILS",
    ],
    description:
        "Get detailed stats for a specific game in a particular sport, such as player performance or team stats.",
    validate: async (runtime: IAgentRuntime) => {
        return !!runtime.getSetting("PERPLEXITY_API_KEY");
    },
    handler: async (
        runtime: IAgentRuntime,
        message: Memory,
        state: State,
        _options: { [key: string]: unknown },
        callback: HandlerCallback
    ) => {
        try {
            // First, clarify with the user which sport and game they are asking about
            const sport = message.content.text.match(
                /(NBA|NFL|MLB|NHL|NCAAF|NCAA Basketball)/i
            );
            const team = message.content.text.match(/([\w\s]+)/i);

            if (!sport || !team) {
                await callback({
                    text: "Yo fam! What league and what team? (e.g., NBA: Lakers).",
                });
                return true;
            }

            const sportName = sport[0];
            const gameTeam = team.slice(1);

            elizaLogger.log(`Fetching stats for ${gameTeam} in ${sportName}`);

            const query = `What are the stats for the ${gameTeam}s in the ${sportName} for this season? Include player stats and any other notable team stats if available. Format the response clearly and concisely.`;
            const { text } = await generatePerplexitySearch(query, runtime);

            if (text) {
                await callback({
                    text: formatGameStats(text),
                });
                return true;
            } else {
                elizaLogger.error("No stats data found.");
                await callback({
                    text: "Sorry, I couldn't find the stats for that game. Please try again later.",
                });
                return false;
            }
        } catch (error) {
            elizaLogger.error("Error fetching game stats:", error);
            await callback({
                text: "Sorry, I encountered an error while fetching the game stats. Please try again later.",
            });
            return false;
        }
    },

    examples: getStatsExamples as ActionExample[][],
} as Action;

export default getStats;
