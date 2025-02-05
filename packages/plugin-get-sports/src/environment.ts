import { IAgentRuntime } from "@elizaos/core";
import { z } from "zod";

export const sportsEnvSchema = z.object({
    SPORTS_API_KEY: z.string().min(1, "Sports API key is required"),
    NEWS_API_KEY: z.string().min(1, "News API key is required"),
});

export type SportsConfig = z.infer<typeof sportsEnvSchema>;

export async function validateSportsConfig(
    runtime: IAgentRuntime
): Promise<SportsConfig> {
    try {
        const config = {
            SPORTS_API_KEY: runtime.getSetting("SPORTS_API_KEY"),
            NEWS_API_KEY: runtime.getSetting("NEWS_API_KEY"),
        };

        return sportsEnvSchema.parse(config);
    } catch (error) {
        if (error instanceof z.ZodError) {
            const errorMessages = error.errors
                .map((err) => `${err.path.join(".")}: ${err.message}`)
                .join("\n");
            throw new Error(
                `Sports configuration validation failed:\n${errorMessages}`
            );
        }
        throw error;
    }
}
