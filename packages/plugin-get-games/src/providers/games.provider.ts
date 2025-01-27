import {
    Provider,
    IAgentRuntime,
    Memory,
    State,
    elizaLogger,
} from "@elizaos/core";
import { generatePerplexitySearch } from "../generation";

const cleanTextWithCitations = (text: string): string => {
    // Split the text into lines to preserve formatting
    const lines = text.split("\n");

    // Process each line individually
    const cleanedLines = lines.map((line) => {
        // Only process lines that actually contain citations
        if (line.includes("[")) {
            // Remove citations while preserving surrounding context
            let cleaned = line.replace(/\[\d+\](?:\s*,\s*\[\d+\])*/g, "");

            // Fix any double spaces created by citation removal
            cleaned = cleaned.replace(/\s{2,}/g, " ");

            // Fix spacing around punctuation
            cleaned = cleaned.replace(/\s+([.,!?:])/g, "$1");

            return cleaned;
        }

        // Return unchanged lines that don't have citations
        return line;
    });

    // Rejoin the lines with original line breaks
    return cleanedLines.join("\n");
};

const SPORTS_QUERIES = [
    {
        sport: "NBA",
        query: (date: string) =>
            `What NBA games are scheduled for ${date}? Include start times and betting lines if available.`,
    },
    {
        sport: "NHL",
        query: (date: string) =>
            `What NHL games are scheduled for ${date}? Include start times and betting lines if available.`,
    },
    {
        sport: "MLB",
        query: (date: string) =>
            `What MLB games are scheduled for ${date}? Include start times and betting lines if available.`,
    },
];

export const gamesProvider: Provider = {
    get: async (
        runtime: IAgentRuntime,
        message: Memory,
        _state?: State
    ): Promise<string> => {
        try {
            const text = message.content.text.toLowerCase().trim();
            const hasGamesIntent = [
                "game",
                "match",
                "playing",
                "schedule",
                "today",
            ].some((word) => text.includes(word));

            if (!hasGamesIntent) {
                return "";
            }

            const now = new Date();
            const formatter = new Intl.DateTimeFormat("en-US", {
                timeZone: "America/New_York",
                weekday: "long",
                year: "numeric",
                month: "long",
                day: "numeric",
            });
            const fullDate = formatter.format(now);

            elizaLogger.log(`Fetching games schedule for ${fullDate}`);

            const searches = SPORTS_QUERIES.map(({ sport, query }) =>
                generatePerplexitySearch(query(fullDate), runtime).then(
                    (result) => ({ sport, result })
                )
            );

            const results = await Promise.all(searches);
            const scheduleText = results
                .map(
                    ({ sport, result }) => `
🏆 ${sport} Games:
${cleanTextWithCitations(result.text)}`
                )
                .join("\n\n");

            return scheduleText.trim() || "No games scheduled for today.";
        } catch (error) {
            elizaLogger.error("Error fetching games schedule:", error);
            return "Unable to fetch today's games schedule at the moment.";
        }
    },
};
