"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConnectorArgumentsError = void 0;
exports.createConnectorRegistry = createConnectorRegistry;
const _2020_js_1 = __importDefault(require("ajv/dist/2020.js"));
/** Schema rejection, distinct from unregistered descriptors and transport failures. */
class ConnectorArgumentsError extends Error {
}
exports.ConnectorArgumentsError = ConnectorArgumentsError;
const boundedField = (value) => typeof value === 'string' && value ? value.slice(0, 128) : undefined;
const validationDetail = (error) => {
    if (!error)
        return 'arguments must match the registered Input schema';
    if (error.keyword === 'required') {
        const field = boundedField(error.params.missingProperty);
        return field ? `field ${JSON.stringify(field)} is required` : 'a required field is missing';
    }
    if (error.keyword === 'additionalProperties') {
        const field = boundedField(error.params.additionalProperty);
        return field
            ? `field ${JSON.stringify(field)} is not allowed`
            : 'an unknown field is not allowed';
    }
    const path = boundedField(error.instancePath.replace(/^\//, '').replaceAll('/', '.'));
    const subject = path ? `field ${JSON.stringify(path)}` : 'arguments';
    return `${subject} ${error.message ?? 'must match the registered Input schema'}`;
};
// Registration is local to this instance; validation preserves descriptor object identity.
function createConnectorRegistry(descriptors) {
    const inputSchemaCompiler = new _2020_js_1.default({
        strict: true,
        allowUnionTypes: true,
        allErrors: false,
        validateFormats: false,
        coerceTypes: false,
        useDefaults: false,
        removeAdditional: false,
        ownProperties: true,
        addUsedSchema: false
    });
    const tools = [...descriptors];
    const inputValidators = new Map(tools.map((tool) => [tool, inputSchemaCompiler.compile(tool.input)]));
    function validateToolArguments(descriptor, args) {
        const validate = inputValidators.get(descriptor);
        if (!validate)
            throw new Error(`unregistered tool descriptor: ${descriptor.connector}/${descriptor.id}`);
        if (validate(args))
            return;
        throw new ConnectorArgumentsError(`connector call rejected: invalid_arguments. Invalid tool arguments for ${descriptor.connector}/${descriptor.id}: ${validationDetail(validate.errors?.[0])}.`);
    }
    return {
        connectorIds: [...new Set(tools.map((tool) => tool.connector))],
        getConnectorTools: (connector) => tools.filter((tool) => tool.connector === connector),
        getDescriptor: (connector, method) => tools.find((tool) => tool.connector === connector && tool.id === method),
        validateToolArguments
    };
}
