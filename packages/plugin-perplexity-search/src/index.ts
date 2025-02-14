import {
    Action,
    elizaLogger,
    HandlerCallback,
    IAgentRuntime,
    Memory,
    Plugin,
    State,
    CacheStore,
} from "@elizaos/core";

import { generatePerplexitySearch } from "./generation.ts";
import OpenAI from "openai";

// Cache configuration
const CACHE_TTL = 1800; // 30 minutes
const CACHE_PREFIX = "perplexity_search:";

// Optimized citation cleaning with regex compilation
const CITATION_REGEX = /\[\d+\](?:\s*,\s*\[\d+\])*/g;
const DOUBLE_SPACE_REGEX = /\s{2,}/g;
const PUNCTUATION_REGEX = /\s+([.,!?:])/g;

export const cleanTextWithCitations = (text: string): string => {
    return text
        .split("\n")
        .map((line) =>
            line.includes("[")
                ? line
                      .replace(CITATION_REGEX, "")
                      .replace(DOUBLE_SPACE_REGEX, " ")
                      .replace(PUNCTUATION_REGEX, "$1")
                : line
        )
        .join("\n");
};

const perplexitySearch: Action = {
    name: "WEB_SEARCH",
    similes: [
        "SEARCH_WEB",
        "INTERNET_SEARCH",
        "LOOKUP",
        "CHECK",
        "QUERY_WEB",
        "FIND_ONLINE",
        "SEARCH_ENGINE",
        "WEB_LOOKUP",
        "ONLINE_SEARCH",
        "FIND_INFORMATION",
    ],
    description:
        "Perform a web search to find information related to the message.",
    validate: async (runtime: IAgentRuntime, message: Memory) => {
        return !!runtime.getSetting("PERPLEXITY_API_KEY");
    },
    handler: async (
        runtime: IAgentRuntime,
        message: Memory,
        state: State,
        options: any,
        callback: HandlerCallback
    ) => {
        try {
            // Check cache first
            const cacheKey = `${CACHE_PREFIX}${message.content.text}`;
            const cachedResult = await runtime.cacheManager.get(cacheKey);
            if (cachedResult) {
                elizaLogger.debug("Cache hit for search query");
                await callback({ text: String(cachedResult) });
                return true;
            }

            // Get recent context
            const recentMessages = await runtime.messageManager
                .getMemories({
                    roomId: message.roomId,
                    unique: true,
                    count: 5,
                })
                .then((memories) =>
                    memories
                        .filter((mem) => mem.userId !== runtime.agentId)
                        .map((mem) => ({
                            role: "user" as const,
                            content: mem.content.text,
                        }))
                        .reverse()
                );

            // Rewrite search query with context
            const openai = new OpenAI();
            const rewrittenQuery = await openai.chat.completions
                .create({
                    messages: [
                        ...recentMessages,
                        {
                            role: "system",
                            content: `Rewrite this search query incorporating context: "${message.content.text}"`,
                        },
                    ],
                    model: "sonar-pro",
                    temperature: 0.1,
                    max_tokens: 100,
                })
                .then(
                    (response) =>
                        response.choices[0]?.message?.content ||
                        message.content.text
                );

            // Perform search
            const { text, citations } = await generatePerplexitySearch(
                rewrittenQuery,
                runtime
            );
            const cleanedText = cleanTextWithCitations(text);

            if (cleanedText) {
                // Cache successful result
                await runtime.cacheManager.set(cacheKey, cleanedText, {
                    expires: CACHE_TTL,
                });
                await callback({
                    text: cleanedText,
                    metadata: {
                        citations,
                        originalQuery: message.content.text,
                    },
                });
                return true;
            }

            elizaLogger.error("Search failed or returned no data");
            return false;
        } catch (error) {
            elizaLogger.error("Error in perplexity search:", error);
            await callback({
                text: "I apologize, but I encountered an error while searching. Please try again.",
            });
            return false;
        }
    },
    examples: [
        [
            {
                user: "{{user1}}",
                content: {
                    text: "Find the latest news about SpaceX launches.",
                },
            },
            {
                user: "{{agentName}}",
                content: {
                    text: "Here is the latest news about SpaceX launches:",
                    action: "WEB_SEARCH",
                },
            },
        ],
        [
            {
                user: "{{user1}}",
                content: {
                    text: "Can you find details about the iPhone 16 release?",
                },
            },
            {
                user: "{{agentName}}",
                content: {
                    text: "Here are the details I found about the iPhone 16 release:",
                    action: "WEB_SEARCH",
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
                    action: "WEB_SEARCH",
                },
            },
        ],
        [
            {
                user: "{{user1}}",
                content: { text: "Check the latest stock price of Tesla." },
            },
            {
                user: "{{agentName}}",
                content: {
                    text: "Here is the latest stock price of Tesla I found:",
                    action: "WEB_SEARCH",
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
                    action: "WEB_SEARCH",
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
                    action: "WEB_SEARCH",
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
                    action: "WEB_SEARCH",
                },
            },
        ],
    ],
} as Action;

export const PerplexitySearchPlugin: Plugin = {
    name: "perplexitySearch",
    description: "Enhanced web search capabilities",
    actions: [perplexitySearch],
    evaluators: [],
    providers: [],
};
