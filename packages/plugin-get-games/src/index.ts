import { Plugin, elizaLogger, IAgentRuntime } from "@elizaos/core";
import { getGames } from "./actions/getGames";
import { getStats } from "./actions/getStats"; // Import the getStats action
import { generatePerplexitySearch } from "./generation";
import { gamesProvider } from "./providers/games.provider";

// Helper function for getting today's games (for getGames action)
async function getTodaysGames(runtime: IAgentRuntime) {
    try {
        const now = new Date();
        const formatter = new Intl.DateTimeFormat("en-US", {
            timeZone: "America/New_York",
            weekday: "long",
            year: "numeric",
            month: "long",
            day: "numeric",
        });
        const fullDate = formatter.format(now);

        const sports = ["NBA"];
        let allGames = "";

        for (const sport of sports) {
            const query = `What ${sport} games are scheduled for today (${fullDate})? Include start times and betting lines if available.`;
            const { text } = await generatePerplexitySearch(query, runtime);
            allGames += `\n${sport} Games:\n${text}\n`;
        }

        return allGames || "No games found for today.";
    } catch (error) {
        elizaLogger.error("Failed to fetch games:", error);
        throw error;
    }
}

// Handler for invoking getGames action
export const getGamesAction = {
    name: "GET_GAMES",
    description: "Get today's sports games schedule",
    handler: async (runtime: IAgentRuntime) => {
        try {
            const games = await getTodaysGames(runtime);
            return {
                text: games,
                success: true,
            };
            // eslint-disable-next-line @typescript-eslint/no-unused-vars
        } catch (error) {
            return {
                text: "Sorry, I couldn't fetch today's games. Please try again later.",
                success: false,
            };
        }
    },
};

// Define getStats handler for fetching game stats
export const getStatsAction = {
    name: "GET_STATS",
    description: "Get stats for a specific sports game",
    handler: async (runtime: IAgentRuntime, message: string) => {
        try {
            const sportRegex = /(NBA|NFL|MLB|NHL|NCAAF|NCAA Basketball)/i;
            const gameRegex = /([\w\s]+) vs ([\w\s]+)/i;
            const sportMatch = message.match(sportRegex);
            const gameMatch = message.match(gameRegex);

            if (!sportMatch || !gameMatch) {
                return {
                    text: "Please specify both the sport and the team (e.g., NBA: Lakers).",
                    success: false,
                };
            }

            const sport = sportMatch[0];
            const teams = gameMatch.slice(1).join(" vs ");
            const query = `What are the stats for the game between ${teams} in ${sport}? Include player stats and team performance if available.`;

            // Perform search for game stats
            const { text } = await generatePerplexitySearch(query, runtime);

            if (text) {
                return {
                    text: `🏀 Stats for the game between ${teams} in ${sport}:\n${text}`,
                    success: true,
                };
            } else {
                return {
                    text: "Sorry, I couldn't find the stats for that game. Please try again later.",
                    success: false,
                };
            }
        } catch (error) {
            elizaLogger.error("Error fetching game stats:", error);
            return {
                text: "Sorry, I encountered an error while fetching the game stats. Please try again later.",
                success: false,
            };
        }
    },
};

// Define the plugin that includes both actions
export const sportsPlugin: Plugin = {
    name: "sportsPlugin",
    description: "Plugin for fetching sports games and game stats",
    actions: [getGames, getStats], // Include both getGames and getStats actions
    providers: [gamesProvider],
};

export default sportsPlugin;
