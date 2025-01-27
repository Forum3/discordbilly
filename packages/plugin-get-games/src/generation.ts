import { elizaLogger, IAgentRuntime } from "@elizaos/core";
import OpenAI from "openai";

interface PerplexityCompletion extends OpenAI.Chat.ChatCompletion {
    citations: string[];
}

export const generatePerplexitySearch = async (
    query: string,
    runtime: IAgentRuntime
): Promise<{ text: string; citations: string[] }> => {
    const apiKey = runtime.getSetting("PERPLEXITY_API_KEY");

    const openai = new OpenAI({
        apiKey: apiKey,
        baseURL: "https://api.perplexity.ai",
    });

    try {
        const completion = (await openai.chat.completions.create({
            messages: [{ role: "user", content: query }],
            model: "llama-3.1-sonar-huge-128k-online",
            temperature: 0.7,
        })) as unknown as PerplexityCompletion;

        const answer = completion.choices[0]?.message?.content || "";
        const citations = completion.citations || [];

        return {
            text: answer,
            citations: citations,
        };
    } catch (error) {
        elizaLogger.error("Error:", error);
        throw error;
    }
};
