import { Plugin, elizaLogger, IAgentRuntime } from "@elizaos/core";
import { getGames } from "./actions/getGames";
import { generatePerplexitySearch } from "./generation";
import { gamesProvider } from "./providers/games.provider";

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

export const getGamesPlugin: Plugin = {
    name: "getGames",
    description: "Plugin for fetching today's sports games",
    actions: [getGames],
    providers: [gamesProvider],
};

export default getGamesPlugin;
