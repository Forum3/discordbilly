import { elizaLogger, IAgentRuntime } from "@elizaos/core";
import OpenAI from "openai";

interface PerplexityCompletion {
    choices: Array<{
        message?: {
            content: string;
            role: "assistant" | "user" | "system";
        };
        finish_reason?: "stop" | "length";
    }>;
    citations?: string[];
    usage?: {
        prompt_tokens: number;
        completion_tokens: number;
        total_tokens: number;
    };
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
            model: "sonar",
            temperature: 0.2,
            top_p: 0.9,
            frequency_penalty: 1,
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
