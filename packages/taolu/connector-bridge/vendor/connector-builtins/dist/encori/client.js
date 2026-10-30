"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.REFERENCE = exports.BASE = void 0;
exports.outputDirectory = outputDirectory;
exports.saveRaw = saveRaw;
exports.checkBody = checkBody;
exports.parseTable = parseTable;
exports.query = query;
exports.references = references;
const node_crypto_1 = require("node:crypto");
const promises_1 = require("node:fs/promises");
const node_os_1 = require("node:os");
const node_path_1 = require("node:path");
const papaparse_1 = __importDefault(require("papaparse"));
const fflate_1 = require("fflate");
exports.BASE = 'https://rnasysu.com/encori';
exports.REFERENCE = `${exports.BASE}/api/ref/ENCORI_referenceData.zip`;
const runtime_1 = require("./runtime");
async function outputDirectory(value, signal) {
    signal?.throwIfAborted();
    const path = typeof value === 'string' && value.trim()
        ? (0, node_path_1.resolve)(value.startsWith('~/') ? (0, node_path_1.join)((0, node_os_1.homedir)(), value.slice(2)) : value)
        : (0, node_path_1.join)((0, node_os_1.homedir)(), 'OpenScienceConnectorData', 'encori');
    await (0, promises_1.mkdir)(path, { recursive: true });
    signal?.throwIfAborted();
    return path;
}
async function saveRaw(raw, endpoint, directory, ctx) {
    const { signal } = ctx;
    const path = (0, node_path_1.join)(await outputDirectory(directory, signal), `${Date.now()}_${endpoint}_${(0, node_crypto_1.randomUUID)()}_official.txt`);
    signal?.throwIfAborted();
    await ctx.publishFile(path, (temporary) => (0, promises_1.writeFile)(temporary, raw, { flag: 'wx', signal }), signal);
    return path;
}
function checkBody(text) {
    const sample = text.slice(0, 5000);
    if (/parameter\s+haven.?t\s+been\s+set\s+correctly|input\s+of\s+.+?parameter\s+is\s+not\s+available/i.test(sample)) {
        throw new runtime_1.EncoriError('upstream_parameter_error', 'Official response rejects the supplied parameters.', false, 200);
    }
    if (/^\s*(?:fatal\s+error|warning\s*:)|<b>(?:Warning|Fatal error)<\/b>|Unable to open file!|^\s*<!doctype\s+html|^\s*<html/i.test(sample)) {
        throw new runtime_1.EncoriError('upstream_response_error', 'Official service returned an error page instead of data. Changing query filters is not a recovery step.', false, 200);
    }
}
function parseTable(text, tableName) {
    const lines = text
        .replace(/^\uFEFF/, '')
        .split(/\r?\n/)
        .filter((line) => line.trim());
    const citation_lines = [];
    while (lines[0]?.trimStart().startsWith('#'))
        citation_lines.push(lines.shift().trim());
    if (!lines.length)
        throw new Error('ENCORI unexpected_response: missing table header.');
    const parsed = papaparse_1.default.parse(lines.join('\n'), { delimiter: '\t', skipEmptyLines: true });
    if (parsed.errors.length)
        throw new Error('ENCORI unexpected_response: invalid TSV.');
    const rows = parsed.data;
    let columns = rows[0];
    if (columns.length < 2)
        throw new Error('ENCORI unexpected_response: missing tab-delimited header.');
    const knownHeaders = [
        'DataSetId',
        'Species',
        'miRfamilyID',
        'miRfamily',
        'miRNAnum',
        'miRNAcat',
        'Assembly'
    ];
    if (tableName && !columns.some((value) => knownHeaders.includes(value))) {
        if (tableName.endsWith('/degradome_ref.txt'))
            columns = ['dataset_id', 'species', 'assembly', 'seq_type', 'cell_tissue'];
        else if (tableName.endsWith('_all_miRNA.txt'))
            columns = ['mirbase_id', 'mirna_name'];
        else if (tableName.includes('fimaly'))
            columns = ['mir_family_id', 'mir_family', 'mirna_count', 'mirna_list'];
        else
            columns = columns.map((_, i) => `column_${i + 1}`);
    }
    else
        rows.shift();
    const records = rows.map((row) => ({
        ...Object.fromEntries(columns.map((column, i) => [column, row[i] ?? null])),
        ...(row.length > columns.length ? { __extra_values__: row.slice(columns.length) } : {})
    }));
    return { columns, citation_lines, records };
}
function resultRows(url, parsed, max, rawPath, warnings = []) {
    const complete = parsed.records.length <= max;
    if (!complete)
        warnings.push('The displayed rows are a preview. Read raw_response_path before making claims about the complete result distribution.');
    return {
        ...(0, runtime_1.success)(url),
        columns: parsed.columns,
        citation_lines: parsed.citation_lines,
        records: parsed.records.slice(0, max),
        total_records: parsed.records.length,
        returned_records: Math.min(max, parsed.records.length),
        is_complete: complete,
        result_scope: complete ? 'complete' : 'partial',
        raw_response_path: rawPath,
        completeness_note: rawPath
            ? 'total_records counts data rows in this official response. The unmodified full response is saved locally.'
            : 'All rows of the selected reference table are returned. No local file was saved.',
        warnings
    };
}
async function query(ctx, args, endpoint, mapping) {
    const params = Object.fromEntries(Object.entries(mapping).map(([key, upstream]) => [upstream, String(args[key]).trim()]));
    if (endpoint === 'miRNATarget') {
        const programs = params.program.split(',').map((value) => value.trim());
        if (programs.some((value) => !['PITA', 'RNA22', 'miRmap', 'DIANA-microT', 'miRanda', 'PicTar', 'TargetScan'].includes(value))) {
            throw new Error('ENCORI invalid_arguments: program must contain supported prediction programs; all is not supported.');
        }
        params.program = programs.join(',');
    }
    if (endpoint === 'RBPMotifScan')
        params.motif = params.motif.toUpperCase();
    const url = `${exports.BASE}/api/${endpoint}/?${new URLSearchParams(params)}`;
    try {
        const raw = await (0, runtime_1.receive)(url, ctx, {}, runtime_1.readBytes);
        const text = new TextDecoder().decode(raw);
        checkBody(text);
        // Save before parsing, so malformed upstream data still has an exact local copy.
        const path = await saveRaw(raw, endpoint, args.output_dir, ctx);
        if (endpoint === 'bindingSite') {
            const records = [], removed = [], citations = [];
            const columns = ['chromosome', 'start', 'end', 'name', 'score', 'strand'];
            for (const line of text.split(/\r?\n/)) {
                if (!line.trim())
                    continue;
                if (line.trimStart().startsWith('#')) {
                    citations.push(line.trim());
                    continue;
                }
                if (/^[^\t]+\t\d+\t\d+\t[^\t]+\t[^\t]+\t[+\-.](?:\t.*)?$/.test(line)) {
                    const values = line.split('\t');
                    records.push({
                        ...Object.fromEntries(columns.map((key, i) => [key, values[i]])),
                        ...(values.length > 6 ? { extra_values: values.slice(6) } : {})
                    });
                }
                else if (!records.length &&
                    /^\s*(?:SELECT\s|FROM\s|WHERE\s|AND\s|ORDER BY\s|LIMIT\s)/i.test(line))
                    removed.push(line);
                else
                    throw new Error(`ENCORI unexpected_response: invalid BED row; official response saved at ${path}`);
            }
            if (!records.length)
                throw new Error(`ENCORI unexpected_response: no valid BED rows; official response saved at ${path}`);
            return {
                ...resultRows(url, { columns, records, citation_lines: citations }, Number(args.max_records ?? 100), path, removed.length
                    ? ['Known SQL prefix removed from parsed BED only; raw_response_path is unmodified.']
                    : []),
                query: params,
                removed_prefix_lines: removed
            };
        }
        const parsed = parseTable(text);
        const warnings = [];
        if (endpoint === 'ceRNA' &&
            parsed.records.some((row) => String(row.hitMiRNAFamilyNum ?? '0') !== '0' && !String(row.hitMiRNAFamily ?? '').trim())) {
            warnings.push('Official results provide family counts without family names. No family names have been inferred.');
        }
        if (endpoint === 'RBPMotifScan')
            warnings.push('QueryMotif and IdentifiedMotif are independent official fields. No reverse complement or sequence transformation was performed; do not infer that relationship.');
        return {
            ...resultRows(url, parsed, Number(args.max_records ?? 20), path, warnings),
            query: params
        };
    }
    catch (error) {
        ctx.signal?.throwIfAborted();
        throw (0, runtime_1.failure)(error, url);
    }
}
async function references(ctx, args) {
    try {
        const raw = await (0, runtime_1.receive)(exports.REFERENCE, ctx, {}, runtime_1.readBytes);
        ctx.signal?.throwIfAborted();
        const selected = args.table_name ? String(args.table_name) : null;
        const entries = [];
        // Read central-directory metadata for every table, but decompress only the selected one.
        const archive = (0, fflate_1.unzipSync)(raw, {
            filter: (entry) => {
                ctx.signal?.throwIfAborted();
                if (entry.name.endsWith('/'))
                    return false;
                entries.push({ name: entry.name, size: entry.originalSize });
                if (entry.name !== selected)
                    return false;
                if (entry.originalSize > runtime_1.MAX_BYTES)
                    throw new runtime_1.EncoriError('response_too_large', 'Selected reference table exceeds the size limit.');
                return true;
            }
        });
        const names = entries.map((entry) => entry.name);
        const files = entries.map(({ name, size }) => ({
            table_name: name,
            size_bytes: size,
            purpose: name.endsWith('degradome_ref.txt')
                ? 'Degradome datasets, species, assemblies and cell/tissue references'
                : name.endsWith('_all_miRNA.txt')
                    ? 'miRNA identifiers and names'
                    : name.includes('fimaly')
                        ? 'miRNA families and member lists'
                        : 'Official reference table; inspect its columns to determine its contents'
        }));
        if (!args.table_name)
            return {
                ...(0, runtime_1.success)(exports.REFERENCE),
                files,
                table_names: names,
                returned_files: files.length,
                selected_table: null,
                records: [],
                total_records: 0,
                returned_records: 0,
                is_complete: true,
                result_scope: 'complete',
                raw_response_path: null,
                warnings: []
            };
        const name = String(args.table_name);
        if (!Object.hasOwn(archive, name))
            throw new Error('ENCORI invalid_arguments: table_name must exactly match an official reference table.');
        const content = archive[name];
        const text = new TextDecoder().decode(content);
        checkBody(text);
        const parsed = parseTable(text, name);
        const max = Number(args.max_records ?? 50);
        const path = parsed.records.length > max ? await saveRaw(content, 'reference', args.output_dir, ctx) : null;
        return {
            ...resultRows(exports.REFERENCE, parsed, max, path),
            files,
            table_names: names,
            returned_files: files.length,
            selected_table: name,
            saved_path: path
        };
    }
    catch (error) {
        ctx.signal?.throwIfAborted();
        throw (0, runtime_1.failure)(error, exports.REFERENCE);
    }
}
