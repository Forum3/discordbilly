import { Plugin } from "@elizaos/core";
import { getCBBLinesAction } from "./actions/getCBBLines";
import { cbbLinesProvider } from "@elizaos/cbb-lines-provider";
import { lineMovementsEvaluator } from "./evaluators/lineMovements";

export const cbbLinesPlugin: Plugin = {
    name: "cbbLines",
    description: "Plugin for fetching and monitoring college basketball game lines",
    actions: [getCBBLinesAction],
    providers: [cbbLinesProvider],
    evaluators: [lineMovementsEvaluator],
    services: [],
    clients: []
};