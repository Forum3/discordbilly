export interface PerplexityMessage {
    content: string;
    role: "system" | "user" | "assistant";
}

export interface PerplexityRequestOptions {
    messages: PerplexityMessage[];
    model: string;
    frequency_penalty?: number;
    max_tokens?: number;
    presence_penalty?: number;
    temperature?: number;
    top_k?: number;
    top_p?: number;
    stream?: boolean;
    return_images?: boolean;
    return_related_questions?: boolean;
    search_domain_filter?: string[];
    search_recency_filter?: "month" | "week" | "day" | "hour";
}

export interface PerplexityResponse {
    choices: {
        message: {
            content: string;
            role: "system" | "user" | "assistant";
        };
        finish_reason: "stop" | "length";
        index: number;
    }[];
    citations: any[];
    created: number;
    id: string;
    model: string;
    object: string;
    usage: {
        completion_tokens: number;
        prompt_tokens: number;
        total_tokens: number;
    };
}
