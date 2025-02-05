import {
    Action,
    elizaLogger,
    HandlerCallback,
    IAgentRuntime,
    Memory,
    Plugin,
    State,
} from "@elizaos/core";

import { generatePerplexitySearch } from "./generation.ts";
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
    name: "WEB_SEARCH",
    similes: [
        "SEARCH_WEB",
        "INTERNET_SEARCH",
        "LOOKUP",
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

        const openai = new OpenAI();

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
                ...recentMessagesLLM,
                {
                    role: "system",
                    content: `
                        A user has initiated a web search with the following query: \`${webSearchPrompt}\`
                        Their previous messages precede this one.
                        Rewrite the query as a standalone search query.
                        `,
                },
            ],
            model: "gpt-4o",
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
    description: "Search web",
    actions: [perplexitySearch],
    evaluators: [],
    providers: [],
};
