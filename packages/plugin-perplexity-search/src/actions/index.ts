import {
    Action,
    elizaLogger,
    HandlerCallback,
    IAgentRuntime,
    Memory,
    Plugin,
    State,
} from "@elizaos/core";

import { generatePerplexitySearch } from "../generation";
import OpenAI from "openai";

export const cleanTextWithCitations = (text: string): string => {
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

const perplexitySearch: Action = {
    name: "PERPLEXITY_WEB_SEARCH",
    similes: [
        "SEARCH",
        "LOOKUP",
        "FIND",
        "CHECK",
        "TELL_ME",
        "WHAT_IS",
        "WHO_IS",
        "WHERE_IS",
        "WHEN_IS",
        "HOW_IS",
        "WHY_IS",
        "GET_INFO",
        "SEARCH_FOR",
        "FIND_OUT",
    ],
    description:
        "Default search action for finding information unless explicitly about betting",
    validate: async (runtime: IAgentRuntime, message: Memory) => {
        const hasKey = !!runtime.getSetting("PERPLEXITY_API_KEY");
        if (!hasKey) return false;

        const text = message.content.text.toLowerCase();

        // Don't trigger for betting-related queries
        const bettingKeywords = [
            "bet",
            "odds",
            "gambling",
            "wager",
            "parlay",
            "spread",
            "moneyline",
            "prop bet",
            "betting",
        ];

        const isBettingQuery = bettingKeywords.some((keyword) =>
            text.includes(keyword)
        );

        // Return true for all non-betting queries
        return !isBettingQuery;
    },
    handler: async (
        runtime: IAgentRuntime,
        message: Memory,
        state: State,
        options: any,
        callback: HandlerCallback
    ) => {
        elizaLogger.log("Composing state for message:", message);
        state = (await runtime.composeState(message)) as State;
        const userId = runtime.agentId;
        elizaLogger.log("User ID:", userId);

        // Get recent messages from memory
        const memoryManager = runtime.messageManager;
        const recentMemories = await memoryManager.getMemories({
            roomId: message.roomId,
            unique: true,
            count: 5,
        });
        const recentMessages = recentMemories.filter(
            (mem) => mem.userId !== userId
        );

        const openai = new OpenAI({
            apiKey: runtime.getSetting("PERPLEXITY_API_KEY"),
            baseURL: "https://api.perplexity.ai",
        });

        const webSearchPrompt = message.content.text;

        elizaLogger.log("web search prompt received:", webSearchPrompt);

        const recentMessagesLLM = recentMessages
            .map((mem) => ({
                role: "user" as const,
                content: mem.content.text,
            }))
            .reverse();

        elizaLogger.log(
            "Rewriting web search prompt with recent messages:",
            recentMessagesLLM
        );

        const rewriteResponse = await openai.chat.completions.create({
            messages: [
                {
                    role: "system",
                    content: `
                        A user has initiated a web search with the following query: \`${webSearchPrompt}\`
                        Their previous messages precede this one.
                        Rewrite the query as a standalone search query.
                    `,
                },
                {
                    role: "user",
                    content: webSearchPrompt,
                },
            ],
            model: "sonar",
            temperature: 0.1,
        });

        const rewrittenWebSearchPrompt =
            rewriteResponse.choices[0]?.message?.content || webSearchPrompt;

        elizaLogger.log(
            "Rewritten web search prompt:",
            rewrittenWebSearchPrompt
        );

        elizaLogger.log(
            "Generating web search with prompt:",
            rewrittenWebSearchPrompt
        );
        const { text: text, citations: sources } =
            await generatePerplexitySearch(rewrittenWebSearchPrompt, runtime);

        // Remove citation references from the text of the form [1], [2], etc.
        const textWithoutCitations = cleanTextWithCitations(text);

        if (textWithoutCitations) {
            await callback({
                text: textWithoutCitations,
            });
            return true;
        } else {
            elizaLogger.error("search failed or returned no data.");
            return false;
        }
    },
    examples: [
        [
            {
                user: "{{user1}}",
                content: { text: "Who has the best record in the NBA?" },
            },
            {
                user: "{{agentName}}",
                content: {
                    text: "Let me check the current NBA standings:",
                    action: "PERPLEXITY_WEB_SEARCH",
                },
            },
        ],
        [
            {
                user: "{{user1}}",
                content: { text: "What's the current NBA standings?" },
            },
            {
                user: "{{agentName}}",
                content: {
                    text: "I'll look up the current NBA standings for you:",
                    action: "PERPLEXITY_WEB_SEARCH",
                },
            },
        ],
        [
            {
                user: "{{user1}}",
                content: {
                    text: "Who won the sports game today?",
                },
            },
            {
                user: "{{agentName}}",
                content: {
                    text: "Let me take a look...",
                    action: "PERPLEXITY_WEB_SEARCH",
                },
            },
        ],
        [
            {
                user: "{{user1}}",
                content: {
                    text: "Who were the star players in todays sports games?",
                },
            },
            {
                user: "{{agentName}}",
                content: {
                    text: "These are the players that absolutely crushed it today:",
                    action: "PERPLEXITY_WEB_SEARCH",
                },
            },
        ],
        [
            {
                user: "{{user1}}",
                content: {
                    text: "What is the schedule for the next FIFA World Cup?",
                },
            },
            {
                user: "{{agentName}}",
                content: {
                    text: "Here is the schedule for the next FIFA World Cup:",
                    action: "PERPLEXITY_WEB_SEARCH",
                },
            },
        ],
        [
            {
                user: "{{user1}}",
                content: { text: "Check the latest odds of the NBA finals." },
            },
            {
                user: "{{agentName}}",
                content: {
                    text: "These are the latest odds for the NBA finals:",
                    action: "PERPLEXITY_WEB_SEARCH",
                },
            },
        ],
        [
            {
                user: "{{user1}}",
                content: {
                    text: "What are the current trending movies in the US?",
                },
            },
            {
                user: "{{agentName}}",
                content: {
                    text: "Here are the current trending movies in the US:",
                    action: "PERPLEXITY_WEB_SEARCH",
                },
            },
        ],
        [
            {
                user: "{{user1}}",
                content: {
                    text: "What is the latest score in the NBA finals?",
                },
            },
            {
                user: "{{agentName}}",
                content: {
                    text: "Here is the latest score from the NBA finals:",
                    action: "PERPLEXITY_WEB_SEARCH",
                },
            },
        ],
        [
            {
                user: "{{user1}}",
                content: { text: "When is the next Apple keynote event?" },
            },
            {
                user: "{{agentName}}",
                content: {
                    text: "Here is the information about the next Apple keynote event:",
                    action: "PERPLEXITY_WEB_SEARCH",
                },
            },
        ],
        [
            {
                user: "{{user1}}",
                content: {
                    text: "What were the biggest moments of tonights games?",
                },
            },
            {
                user: "{{agentName}}",
                content: {
                    text: "Let me search for tonight's game highlights and key moments:",
                    action: "PERPLEXITY_WEB_SEARCH",
                },
            },
        ],
        [
            {
                user: "{{user1}}",
                content: {
                    text: "How did the games go today?",
                },
            },
            {
                user: "{{agentName}}",
                content: {
                    text: "I'll check today's game results and highlights:",
                    action: "PERPLEXITY_WEB_SEARCH",
                },
            },
        ],
    ],
} as Action;

export const PerplexitySearchPlugin: Plugin = {
    name: "perplexitySearch",
    description: "Search web",
    actions: [perplexitySearch],
    evaluators: [],
    providers: [],
};
