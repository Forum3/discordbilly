import { Plugin } from "@elizaos/core";
import { bootstrapPlugin } from "@elizaos/plugin-bootstrap";
import { getSportsPlugin } from "@elizaos/plugin-get-sports";
import { generateShitpostAction } from "./actions/generateShitpost";
import { boredShitposterEvaluator } from "./evaluators/boredShitposter";

export const boredShitposterPlugin: Plugin = {
    name: "boredShitposter",
    description: "Plugin that generates sports shitposts when bored",
    actions: [generateShitpostAction, getSportsPlugin.actions[0]],
    evaluators: [boredShitposterEvaluator],
    providers: [bootstrapPlugin.providers[0]],
    services: []
};

export default boredShitposterPlugin;