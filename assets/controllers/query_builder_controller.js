import { Controller } from "@hotwired/stimulus";

import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryBuilderDnD } from '@react-querybuilder/dnd';
import * as ReactDnD from 'react-dnd';
import * as ReactDndHtml5Backend from 'react-dnd-html5-backend';
import * as ReactDndTouchBackend from 'react-dnd-touch-backend';
import {
    defaultCombinators,
    defaultOperators,
    defaultPlaceholderFieldName,
    defaultPlaceholderOperatorName,
    defaultPlaceholderValueName,
    defaultRuleProcessorJsonLogic,
    defaultRuleProcessorParameterized,
    defaultTranslations,
    joinWith,
    ValueSelector,
} from "react-querybuilder";
import { formatQuery, QueryBuilder } from "react-querybuilder";
import { QueryBuilderBootstrap } from "@react-querybuilder/bootstrap";
import { parseJsonLogic } from "react-querybuilder/parseJsonLogic";
import { toValuesArray, unlistedListValues } from "./unlisted_list_values.js";
import("react-querybuilder/dist/query-builder.css");

const listOperators = ['in', 'notIn'];

// The placeholder row is what a single select shows until a value is picked. A multiselect has
// no use for it: it would be one more row to pick, stored among the values of the list.
const ListValueSelector = (props) => React.createElement(ValueSelector, props.multiple
    ? { ...props, options: props.options.filter((option) => option.name !== defaultPlaceholderValueName) }
    : props);

// The operators offered when the 'operators' form option is not set, before the type filters.
const defaultOperatorNames = [
    '=',
    'null',
    'contains', 'doesNotContain', 'beginsWith', 'endsWith',
    '>', '>=', '<', '<=',
    'in',
];

/**
 * stimulusFetch: 'lazy'
 */
export default class extends Controller {
    #root;

    // List of fields with type 'date' to handle custom date operators (<=ndays and >=ndays).
    #fieldsDate = [];

    // List of fields with type 'number' to handle custom 'null' operator.
    #fieldsNumber = [];

    // Values declared per field, to reopen a stored equality as the 'valuesList' operator it was.
    #fieldsValues = {};

    // The same values as the options of their editors. Kept out of the field object handed to
    // the library: it reads fieldData.values before asking getValues, where the options follow
    // the operator.
    #fieldsValueOptions = {};

    // Operators declared per field, offered in place of the global list. Kept out of the field
    // object handed to the library: it reads fieldData.operators before asking getOperators, where
    // the labels, the translations and the custom operators are handled.
    #fieldsOperators = {};

    // List of operators available (by default before filtering).
    #operators = defaultOperatorNames;

    // Whether the 'operators' form option replaced the default list (custom operators then require an explicit opt-in).
    #operatorsCustomized = false;

    // Lang used when the requested lang has no labels.
    #fallbackLang = 'en';

    #labelsByLang = {
        'en': {
            fields: {
                title: 'Fields',
            },
            operators: {
                title: 'Operators',
                '=': 'is equal to',
                '!=': 'is not equal to',
                '<': 'is less than',
                '>': 'is greater than',
                '<=': 'is less than or equal to',
                '>=': 'is greater than or equal to',
                between: 'between',
                notBetween: 'not between',
                contains: 'contains',
                doesNotContain: 'does not contain',
                beginsWith: 'begins with',
                endsWith: 'ends with',
                in: 'in',
                notIn: 'not in',
                null: 'is empty',
                notNull: 'is not empty',
                regex: 'matches the regular expression',
                notRegex: 'does not match the regular expression',
                '<=ndays': 'is less than or equal to N day(s)',
                '>=ndays': 'is greater than or equal to N day(s)',
                valuesList: 'List of values',
            },
            value: { title: 'Value' },
            addRule: { label: '+ Rule', title: 'Add a rule' },
            removeRule: { label: '⨯', title: 'Remove the rule' },
            addGroup: { label: '+ Group', title: 'Add a group' },
            removeGroup: { label: '⨯', title: 'Remove the group' },
            and: 'AND',
            or: 'OR',
            not: 'NOT',
            validationError: 'This rule is incomplete',
        },
        'fr': {
            fields: {
                title: 'Champs',
            },
            operators: {
                title: 'Opérateurs',
                '=': 'est égal à',
                '!=': "n'est pas égal à",
                '<': 'est inférieur à',
                '>': 'est supérieur à',
                '<=': 'est inférieur ou égal à',
                '>=': 'est supérieur ou égal à',
                between: 'entre',
                notBetween: 'n\'est pas entre',
                contains: 'contient',
                doesNotContain: 'ne contient pas',
                beginsWith: 'commence par',
                endsWith: 'se termine par',
                in: 'dans',
                notIn: 'pas dans',
                null: 'est vide',
                notNull: 'n\'est pas vide',
                regex: 'correspond à l\'expression régulière',
                notRegex: 'ne correspond pas à l\'expression régulière',
                '<=ndays': 'est inférieure ou égale à N jour(s)',
                '>=ndays': 'est supérieure ou égale à N jour(s)',
                valuesList: 'Liste de valeurs',
            },
            value: { title: 'Valeur' },
            addRule: { label: '+ Règle', title: 'Ajouter une règle' },
            removeRule: { label: '⨯', title: 'Supprimer la règle' },
            addGroup: { label: '+ Groupe', title: 'Ajouter un groupe' },
            removeGroup: { label: '⨯', title: 'Supprimer le groupe' },
            and: 'ET',
            or: 'OU',
            not: 'NON',
            validationError: 'Cette règle est incomplète',
        },
    };

    static values = {
        conditions: Object,
        fields: Array,
        operators: Array,
        processor: String,
        lang: { type: String, default: 'fr' },
    };

    static targets = ["queryBuilder", "input"];

    // The query as the editor holds it, tracked from onQueryChange, so a remount starts from what
    // the user typed rather than from the 'conditions' the page was rendered with.
    #query = null;

    // The 'fields', 'operators' and 'lang' values the editor was mounted with, serialized: an
    // attribute write carrying what the editor already has is not a change.
    #mountedSettings = null;

    // The 'processor' value the hidden input was last written for. Not part of the mount: a
    // change of format is a rewrite of the input, not a rebuild of the editor.
    #appliedProcessor = null;

    connect() {
        const fields = this.#readSettings();
        this.#appliedProcessor = this.processorValue;
        this.#query = this.#getDefaultQuery();
        this.#mount(fields, this.#query);
    }
    disconnect() {
        this.#root?.unmount();
        this.#root = null;
    }

    // Stimulus invokes these once after initialize(), before connect(), when there is no root yet,
    // and then on every write of the attribute, the same value included. Neither is a reason to
    // rebuild the editor. A real change rebuilds the editor from the three values and remounts it
    // with the query as it currently is, so the rules typed since the page load are kept.
    fieldsValueChanged() {
        this.#settingsChanged();
    }
    operatorsValueChanged() {
        this.#settingsChanged();
    }
    langValueChanged() {
        this.#settingsChanged();
    }

    // Same guards. A real change stores the tree the editor holds in the new format, the
    // migration a form reopened on a value saved under another processor would otherwise wait
    // for the first edit to get.
    processorValueChanged() {
        if (!this.#root || this.processorValue === this.#appliedProcessor) {
            return;
        }
        this.#appliedProcessor = this.processorValue;
        this.#onQueryChange(this.#query);
    }

    #settingsChanged() {
        if (!this.#root || this.#serializeSettings() === this.#mountedSettings) {
            return;
        }
        const fields = this.#readSettings();
        // A field that gained or lost its values changed the editor of its lists, and the shape
        // they are held in with it.
        const query = this.#alignListValues(this.#pruneQuery(this.#query, this.#offeredOperators(fields)));
        this.#root.unmount();
        // Before the mount: the options of a list are read from the query the editor holds.
        this.#query = query;
        this.#mount(fields, query);
        // The pruned tree goes through the active processor like any edit, so the hidden input
        // never carries a rule the server would refuse, for naming a field absent from 'fields'
        // or an operator its field does not offer, and dirty-state trackers see the change.
        this.#onQueryChange(query);
    }

    #serializeSettings() {
        return JSON.stringify([this.fieldsValue, this.operatorsValue, this.langValue]);
    }

    // Everything the editor is built from, read again from the current values: the global
    // operator list, then the field list handed to the library. Records what was read, for
    // #settingsChanged to tell a change from a rewrite.
    #readSettings() {
        this.#applyOperators();
        const fields = this.#buildFields();
        this.#mountedSettings = this.#serializeSettings();
        return fields;
    }

    // An empty 'operators' value is the option left unset: the defaults come back, custom
    // operators included.
    #applyOperators() {
        this.#operatorsCustomized = this.operatorsValue.length > 0;
        this.#operators = this.#operatorsCustomized ? this.operatorsValue : defaultOperatorNames;
    }

    // The field list handed to the library, sorted by label, and with it the per-field
    // bookkeeping the processors rely on (dates, numbers, values, operators), rebuilt from the
    // current 'fields' value.
    #buildFields() {
        this.#fieldsDate = [];
        this.#fieldsNumber = [];
        this.#fieldsValues = {};
        this.#fieldsValueOptions = {};
        this.#fieldsOperators = {};
        const fields = [];
        for (const fieldConfig of this.fieldsValue) {
            this.#setFieldOperators(fieldConfig);
            fields.push({
                name: fieldConfig.name,
                label: this.#makeFieldLabel(fieldConfig),
                ...this.#setFieldType(fieldConfig),
                ...this.#setFieldValues(fieldConfig),
            });
        }
        fields.sort((a, b) => a.label.localeCompare(b.label, this.langValue));
        return fields;
    }

    // The operators offered on each field, as #getOperators hands them to the library, so the
    // pruning and the select agree on what a rule can hold.
    #offeredOperators(fields) {
        const getOperators = this.#getOperators();
        return new Map(fields.map((field) => [
            field.name,
            new Set(getOperators(field.name, { fieldData: field }).map((operator) => operator.name)),
        ]));
    }

    // Drops the rules the new values leave nowhere to stand, on a field the list no longer
    // declares or with an operator its field no longer offers, and a group left empty with them.
    // Keeping them is worse on both sides: the select has no option for the vanished field or
    // operator and shows the first one while the rule still holds the old name, and the server
    // refuses the tree anyway. A rule with no field or no operator picked yet is not one of those
    // and stays; the root group stays whatever is left in it. A 'valuesList' rule whose field no
    // longer offers that operator, or no longer declares its value, becomes the equality it is
    // stored as when the field offers '=': the value stays visible, in a text input, which is
    // also how such a rule reopens. A value not picked yet is not one that vanished.
    #pruneQuery(group, offeredOperators) {
        const rules = [];
        for (const rule of group.rules ?? []) {
            if (rule && Array.isArray(rule.rules)) {
                const nestedGroup = this.#pruneQuery(rule, offeredOperators);
                if (nestedGroup.rules.length) {
                    rules.push(nestedGroup);
                }
                continue;
            }
            if (!rule || 'object' !== typeof rule || rule.field === defaultPlaceholderFieldName) {
                rules.push(rule);
                continue;
            }
            const offered = offeredOperators.get(rule.field);
            if (!offered) {
                continue;
            }
            if (rule.operator === 'valuesList') {
                const picked = null != rule.value && '' !== rule.value && rule.value !== defaultPlaceholderValueName;
                if (offered.has('valuesList') && (!picked || (this.#fieldsValues[rule.field] ?? []).includes(rule.value))) {
                    rules.push(rule);
                } else if (offered.has('=')) {
                    rules.push({ ...rule, operator: '=', value: picked ? rule.value : '' });
                }
                continue;
            }
            if (rule.operator === defaultPlaceholderOperatorName || offered.has(rule.operator)) {
                rules.push(rule);
            }
        }
        return { ...group, rules };
    }

    #mount(fields, query) {
        const queryBuilder = React.createElement(QueryBuilder, {
            fields,
            onQueryChange: (changedQuery) => this.#onQueryChange(changedQuery),
            defaultQuery: query,
            combinators: this.#getCombinators(),
            getOperators: this.#getOperators(),
            getValues: this.#getValues(),
            getValueEditorType: this.#getValueEditorType(),
            getInputType: this.#getInputType(),
            translations: this.#getTranslations(),
            autoSelectField: false,
            autoSelectValue: false,
            listsAsArrays: true,
            enableDragAndDrop: true,
            enableMountQueryChange: false,
            controlClassnames: { queryBuilder: 'queryBuilder-branches' },
            controlElements: { valueSelector: ListValueSelector },
        });
        this.#root = createRoot(this.queryBuilderTarget);
        this.#root.render(
            React.createElement(QueryBuilderDnD, {
                dnd: { ...ReactDnD, ...ReactDndHtml5Backend, ...ReactDndTouchBackend },
                children: [React.createElement(QueryBuilderBootstrap, {}, queryBuilder)],
            }),
        );
    }

    #onQueryChange(query) {
        this.#query = query;
        // Handle the native input value: the tree as the editor holds it, nothing to format.
        // An emptied editor stores the same empty object as the two other processors, so the
        // server reads "no condition" from one and the same sentinel.
        if (this.processorValue === 'native') {
            const nativeTree = this.#toNativeTree(query);
            this.#updateInputValue(JSON.stringify(nativeTree.rules.length ? nativeTree : {}));
            return;
        }
        let ruleProcessor = this.#getRuleProcessor();
        const queryFormatted = formatQuery(query, {
            format: "jsonlogic",
            ruleProcessor,
        });

        // Handle jsonLogic input value (only jsonLogic tree).
        // An empty builder formats to false: store an empty object, never the JSON scalar '""',
        // which the 'conditions' Object value would refuse to parse when the form is
        // re-rendered after a failed validation, leaving the editor unmounted.
        if (this.processorValue === 'jsonLogic') {
            this.#updateInputValue(JSON.stringify(false === queryFormatted ? {} : queryFormatted));
        }

        // Handle parameterized SQL input value (keep jsonLogic tree and add SQL and params)
        if (this.processorValue === 'parameterized') {
            ruleProcessor = this.#getParameterizedRuleProcessor();
            const parameterizedQueryFormatted = formatQuery(query, {
                format: 'parameterized',
                ruleProcessor,
            });
            // An empty editor stores the same empty object as the two other processors, not a
            // wrapper around an empty tree and the neutral "(1 = 1)": the server reads null from
            // either, and the input keeps the value the page was rendered with, so nothing fires
            // for a form the user has not changed.
            if (false === queryFormatted) {
                this.#updateInputValue(JSON.stringify({}));
                return;
            }
            const inputValue = {
                conditionTree: queryFormatted,
                parameterizedSql: parameterizedQueryFormatted,
            };
            this.#updateInputValue(JSON.stringify(inputValue));
        }
    }

    // Guarded so the initial render does not fire a spurious event (e.g. form dirty trackers).
    #updateInputValue(value) {
        if (this.inputTarget.value === value) {
            return;
        }
        this.inputTarget.value = value;
        this.inputTarget.dispatchEvent(new Event('input', { bubbles: true }));
        this.inputTarget.dispatchEvent(new Event('change', { bubbles: true }));
    }

    #makeFieldLabel(fieldConfig) {
        let label = fieldConfig.label ?? fieldConfig.name;
        if (fieldConfig.labelInformation) {
            label += `     (${fieldConfig.labelInformation})`;
        }
        return label;
    }

    #setFieldType(fieldConfig) {
        if (fieldConfig.type === 'date') {
            // Memorize date fields to handle custom date operators (<=ndays and >=ndays) in the rule processor.
            this.#fieldsDate.push(fieldConfig.name);
        }
        if (fieldConfig.type === 'number') {
            // Memorize number fields to handle custom 'null' operator in the rule processor.
            this.#fieldsNumber.push(fieldConfig.name);
        }
        // These four are the whole of the ValueType enum, and the form option refuses anything else
        // server-side, so the text fallback only covers a controller fed by hand.
        switch (fieldConfig.type) {
            case 'date': return this.#setFieldTypeDate();
            case 'number': return this.#setFieldTypeNumber();
            case 'boolean': return this.#setFieldTypeBoolean();
            default: return this.#setFieldTypeText();
        };
    }

    #setFieldTypeText() {
        return {
            inputType: 'text',
            datatype: 'string',
        };
    }
    #setFieldTypeDate() {
        return {
            // 'inputType' is managed in 'getInputType' to handle the custom date operators (<=ndays and >=ndays)
            datatype: 'date',
        };
    }
    #setFieldTypeNumber() {
        return {
            inputType: 'number',
            datatype: 'number',
        };
    }
    #setFieldTypeBoolean() {
        return {
            inputType: 'boolean',
            datatype: 'boolean',
            valueEditorType: 'checkbox',
            defaultValue: false,
        };
    }
    #setFieldValues(fieldConfig) {
        // An empty list is not a list of values: it would still declare the field as a select,
        // offering a 'List of values' operator whose editor holds nothing but its placeholder —
        // a rule the user can pick and never complete.
        if (!fieldConfig.values?.length) {
            return {};
        }
        const values = fieldConfig.values.map((value) => ({ name: value.value ?? value.name, label: value.label ?? value.name }));
        // Memorize what a 'valuesList' rule on this field can hold, to reopen it as such.
        this.#fieldsValues[fieldConfig.name] = values.map((value) => value.name);
        this.#fieldsValueOptions[fieldConfig.name] = values;
        return {};
    }
    #hasListValues(fieldName) {
        return (this.#fieldsValues[fieldName] ?? []).length > 0;
    }

    // The options of a value editor. An 'in' or 'notIn' list also gets the values its field's
    // rules hold beyond the declared ones, read from the query as the editor holds it: a stored
    // value the field no longer lists, or the text a rule held before its operator became a list.
    // The other editors of the field ('List of values') only offer what the field declares.
    #getValues() {
        return (fieldName, operator) => {
            const options = this.#fieldsValueOptions[fieldName] ?? [];
            if (!options.length || !listOperators.includes(operator)) {
                return options;
            }
            const unlisted = unlistedListValues(fieldName, this.#fieldsValues[fieldName], this.#query)
                .filter((option) => option.name !== defaultPlaceholderValueName);
            return [...options, ...unlisted];
        };
    }

    // The value an 'in' or 'notIn' rule hands its editor: the array of the multiselect on a field
    // with values, one value per line for the textarea of a field without.
    #toListEditorValue(rule) {
        if (this.#hasListValues(rule.field)) {
            return toValuesArray(rule.value);
        }
        return Array.isArray(rule.value) ? rule.value.join('\n') : rule.value;
    }

    // The list an 'in' or 'notIn' rule stores, the same in every processor. On a field with
    // values it is the array of the multiselect, whatever the rule held when its operator was
    // picked (the text of an '=' rule, the placeholder of a 'List of values' select left
    // unpicked). On a field without, it is the text of the textarea, its newlines folded into the
    // commas the library splits its lists on.
    #toStoredListValue(fieldName, value) {
        if (this.#hasListValues(fieldName)) {
            return toValuesArray(value).filter((item) => item !== defaultPlaceholderValueName);
        }
        return 'string' === typeof value ? value.replaceAll(/\n/g, ',') : value;
    }

    // Lists put back in the shape of their editor after the 'fields' value changed under a query
    // the user is editing. Nothing else is touched: a text being typed stays as typed.
    #alignListValues(group) {
        return {
            ...group,
            rules: group.rules.map((rule) => {
                if (rule && Array.isArray(rule.rules)) {
                    return this.#alignListValues(rule);
                }
                if (rule && 'object' === typeof rule && listOperators.includes(rule.operator)) {
                    return { ...rule, value: this.#toListEditorValue(rule) };
                }
                return rule;
            }),
        };
    }
    #setFieldOperators(fieldConfig) {
        // The form refuses an empty list; this only covers a controller fed by hand.
        if (!fieldConfig.operators?.length) {
            return;
        }
        this.#fieldsOperators[fieldConfig.name] = fieldConfig.operators;
    }

    #getCombinators() {
        return defaultCombinators.map(combinator => {
            if (combinator.name === 'and') {
                return { ...combinator, label: this.#getLabelTranslation('and') };
            }
            if (combinator.name === 'or') {
                return { ...combinator, label: this.#getLabelTranslation('or') };
            }
            return combinator;
        });
    }

    #getOperators() {
        return (fieldName, { fieldData }) => {
            // A field with its own list gets it as written: exhaustive, in that order, and free of
            // the type filters below — the developer named these operators for this very field.
            if (this.#fieldsOperators[fieldName]) {
                return this.#makeFieldOperators(this.#fieldsOperators[fieldName], fieldName);
            }
            let operators = defaultOperators.filter(
                (op) => this.#operators.includes(op.name)
            );
            // Reorder operators list.
            operators.sort((a, b) => {
                const indexA = this.#operators.indexOf(a.name);
                const indexB = this.#operators.indexOf(b.name);
                return indexA - indexB;
            });
            // Translate operator labels
            operators = operators.map((op) => {
                return { ...op, label: this.#makeOperatorLabel(op.name, op.label) };
            });
            // Remove '>', '>=', '<', '<=' operators for not number or date fields.
            if (!['number', 'date'].includes(fieldData.datatype)) {
                operators = operators.filter((op) => !['>', '>=', '<', '<='].includes(op.name));
            }
            // 'contains', 'doesNotContain', 'beginsWith', 'endsWith' and 'in' operators only for text fields (string).
            if (fieldData.datatype !== 'string') {
                operators = operators.filter((op) => !['contains', 'doesNotContain', 'beginsWith', 'endsWith', 'in'].includes(op.name));
            }
            // Add the ‘regex’ and ‘notRegex’ operators for text fields.
            if (fieldData.inputType === 'text') {
                if (this.#isOperatorActive('regex')) {
                    operators.push({ name: 'regex', label: this.#makeOperatorLabel('regex'), value: 'regex' });
                }
                if (this.#isOperatorActive('notRegex')) {
                    operators.push({ name: 'notRegex', label: this.#makeOperatorLabel('notRegex'), value: 'notRegex' });
                }
            }
            // Add the ‘ndays’ operators for date fields.
            if (fieldData.datatype === 'date') {
                if (this.#isOperatorActive('<=ndays')) {
                    operators.push({ name: '<=ndays', label: this.#makeOperatorLabel('<=ndays'), value: '<=ndays' });
                }
                if (this.#isOperatorActive('>=ndays')) {
                    operators.push({ name: '>=ndays', label: this.#makeOperatorLabel('>=ndays'), value: '>=ndays' });
                }
            }
            // Add the ‘valuesList’ operator if the field contains a list of values.
            if (fieldName && this.#hasListValues(fieldName) && this.#isOperatorActive('valuesList')) {
                operators.push({ name: 'valuesList', label: this.#makeOperatorLabel('valuesList'), value: 'valuesList' });
            }
            // A customized operators list also drives the display order, custom operators included.
            if (this.#operatorsCustomized) {
                operators.sort((a, b) => this.#operators.indexOf(a.name) - this.#operators.indexOf(b.name));
            }

            return operators;
        };
    }

    // The library's own operators keep their definition, the custom ones are built as the global
    // list builds them. 'valuesList' still needs the field's values: a select with nothing to pick
    // is not an operator the user can complete.
    #makeFieldOperators(names, fieldName) {
        const operators = [];
        for (const name of names) {
            if (name === 'valuesList' && !this.#hasListValues(fieldName)) {
                continue;
            }
            const defaultOperator = defaultOperators.find((op) => op.name === name);
            operators.push(defaultOperator
                ? { ...defaultOperator, label: this.#makeOperatorLabel(name, defaultOperator.label) }
                : { name, label: this.#makeOperatorLabel(name), value: name });
        }
        return operators;
    }

    // Custom operators (regex, notRegex, ndays, valuesList) are active by default;
    // once the 'operators' form option is set, they must be listed there. A field with its own
    // list answers for itself, whatever the option says.
    #isOperatorActive(name, fieldName = null) {
        if (fieldName && this.#fieldsOperators[fieldName]) {
            return this.#fieldsOperators[fieldName].includes(name);
        }
        return !this.#operatorsCustomized || this.#operators.includes(name);
    }

    #makeOperatorLabel(name, fallbackLabel = null) {
        const label = this.#getLabelTranslation('operators')[name] || fallbackLabel || name;
        return `${label}   ( ${name} )`;
    }

    // 'in' and 'notIn' pick several of the field's values when it declares some, in a
    // multiselect stored as an array (listsAsArrays): a value holding a comma survives, where a
    // comma-joined string would split it. Without values they keep the textarea, one per line.
    #getValueEditorType() {
        return (field, operator) => {
            switch (operator) {
                case 'valuesList':
                    return 'select';
                case 'in':
                case 'notIn':
                    return this.#hasListValues(field) ? 'multiselect' : 'textarea';
                default:
                    return 'text';
            }
        };
    }

    #getInputType() {
        return (field, operator, { fieldData }) => {
            if (fieldData.datatype && fieldData.datatype === 'date') {
                return ['<=ndays', '>=ndays'].includes(operator) ? 'number' : 'date';
            }
            return fieldData.inputType || 'text';
        };
    }

    #getRuleProcessor() {
        return (rule, opts) => {
            // Replace 'valuesList' operator with equality check
            if (rule.operator === 'valuesList') {
                return { ['==']: [{ var: rule.field }, rule.value]};
            }
            // Handle 'regex' and 'notRegex' operators. The tree always carries a delimited pattern,
            // in the jsonLogic and parameterized processors: it is JsonLogic, evaluated by the
            // 'regex' operation this bundle ships, and a bare pattern makes preg_match fail. The SQL
            // parameter is built from the raw value by the parameterized processor, which is where
            // MySQL's delimiter-less REGEXP is served, and the native processor stores the raw
            // value too.
            if (['regex', 'notRegex'].includes(rule.operator)) {
                return {[rule.operator]: [{ var: rule.field }, this.#delimitRegexPattern(rule.value)]};
            }
            // Handle '<=ndays' and '>=ndays' operators. They carry their own JsonLogic operation,
            // declared back in #getDefaultQuery, and hinge on the operator alone: keying them on
            // the field type would drop a stored rule as soon as its field leaves the 'fields'
            // option, silently, on the next save.
            if (['<=ndays', '>=ndays'].includes(rule.operator)) {
                // Set empty string if the value is not a number (e.g. date string AAAA-MM-JJ)
                const value = isNaN(rule.value) ? '' : rule.value;
                return {[rule.operator]: [{ var: rule.field }, value]};
            }
            // Any other operator on a date field keeps its value checked, but goes through the
            // library so the emitted operation is valid JsonLogic ('=' becomes '==', 'null'
            // becomes an equality against null) and can be parsed back when the form reopens.
            if (this.#fieldsDate.includes(rule.field)) {
                rule = {
                    ...rule,
                    value: this.#normalizeDateValue(rule),
                };
            }
            if (listOperators.includes(rule.operator)) {
                rule = {
                    ...rule,
                    value: this.#toStoredListValue(rule.field, rule.value),
                };
            }
            // On a number field, 'is empty' also covers 0 (documented in the README).
            if (rule.operator === 'null' && this.#fieldsNumber.includes(rule.field)) {
                rule = {
                    ...rule,
                    operator: 'in',
                    value: [null, 0],
                };
            }
            // 'is not empty' is its complement, or a 0 would satisfy both operators at once.
            // Emitted as its own operation, declared back in #getDefaultQuery: the standard
            // {"!": {"in": ...}} would reopen as a negated group holding an 'is empty' rule, and
            // since the NOT toggle is hidden the editor would then display the opposite meaning.
            if (rule.operator === 'notNull' && this.#fieldsNumber.includes(rule.field)) {
                return {'notNull': [{ var: rule.field }, [null, 0]]};
            }
            return defaultRuleProcessorJsonLogic(rule, opts);
        };
    };

    // Keeps an incomplete date out of the tree: the library would otherwise serialize whatever
    // the editor held. 'between' carries both bounds in a single comma-separated value.
    #normalizeDateValue(rule) {
        const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value);
        if (['between', 'notBetween'].includes(rule.operator)) {
            const bounds = String(rule.value).split(',');
            return bounds.length === 2 && bounds.every(isDate) ? rule.value : '';
        }
        return isDate(rule.value) ? rule.value : '';
    }

    #getParameterizedRuleProcessor() {
        return (rule, opts) => {
            // On a number field, 'is empty' also covers 0, like the jsonLogic processor and as the
            // README states. The fragment is written out rather than delegated: "field in (null, 0)"
            // never matches NULL in SQL. Stays above the generic 'null' branch, which returns first.
            if (rule.operator === 'null' && this.#fieldsNumber.includes(rule.field)) {
                return {
                    sql: '( '+rule.field+' is null or '+rule.field+' = ? )',
                    params: [0]
                };
            }
            // Complement of the branch above, so a 0 is never both empty and not empty.
            if (rule.operator === 'notNull' && this.#fieldsNumber.includes(rule.field)) {
                return {
                    sql: '( '+rule.field+' is not null and '+rule.field+' <> ? )',
                    params: [0]
                };
            }
            // Handle 'null' operator
            if (rule.operator === 'null') {
                return {
                    sql: '( '+rule.field+' is null )',
                    operator: '',
                    params: null
                }
            }
            // Replace 'valuesList' operator with equality check
            if (rule.operator === 'valuesList') {
                return {
                    sql: '( '+rule.field+' = ? )',
                    params: [rule.value]
                }
            }
            // Handle 'regex' operator
            if ('regex' === rule.operator) {
                // Create a case-insensitive regex
                return {
                    sql: '( lower('+rule.field+') regexp lower(?) )',
                    params: [rule.value]
                };
            }
            // Handle 'notRegex' operator
            if ('notRegex' === rule.operator) {
                // Create a case-insensitive regex
                return {
                    sql: '( lower('+rule.field+') not regexp lower(?) )',
                    params: [rule.value]
                };
            }
            // Handle '<=ndays' and '>=ndays' operators. Keyed on the operator alone, like the
            // jsonLogic processor, so the rule is never dropped when its field is no longer
            // declared as a date.
            if (['<=ndays', '>=ndays'].includes(rule.operator)) {
                rule = {
                    ...rule,
                    field: 'datediff( curdate(), '+rule.field+' )',
                    operator: rule.operator.replace('ndays', '')
                };
            }
            if (listOperators.includes(rule.operator)) {
                rule = {
                    ...rule,
                    value: this.#toStoredListValue(rule.field, rule.value),
                };
            }
            // Handle 'contains' and 'doesNotContain' operators with a like %value%
            if (['contains', 'doesNotContain'].includes(rule.operator)) {
                const sqlOperator = rule.operator === 'contains' ? 'like' : 'not like';
                return {
                    sql: '( '+rule.field+' '+sqlOperator+' ? )',
                    params: [`%${rule.value}%`]
                };
            }

            const base = defaultRuleProcessorParameterized(rule, opts);

            // An empty sql is how the library signals a rule it cannot express, an 'in' with no
            // value for instance. Wrapping it would emit a literal '(  )' and break the statement,
            // so it is passed through for formatQuery to drop the rule.
            if (!base || !base.sql) {
                return base;
            }

            return {
                sql: '( '+base.sql+' )',
                params: base.params,
            };
        };
    }

    // The tree as the editor holds it, without the keys the library adds for its own bookkeeping
    // (ids, paths), so what is stored is what react-querybuilder documents: a group is
    // {combinator, not, rules}, a rule {field, operator, value}. Two things are left out, as
    // formatQuery does for the two other processors: a rule without a field or an operator picked
    // yet, which could not pass the server-side check and is not a reason to refuse the rules the
    // user did complete, and a group left without rules, which means nothing and, compiled
    // naively, is a clause that is always true — inside an 'or', every row.
    #toNativeTree(group) {
        const rules = [];
        for (const rule of group.rules ?? []) {
            // The string of an independent combinator, never emitted by this editor.
            if (!rule || 'object' !== typeof rule) {
                continue;
            }
            if (Array.isArray(rule.rules)) {
                const nestedGroup = this.#toNativeTree(rule);
                if (nestedGroup.rules.length) {
                    rules.push(nestedGroup);
                }
                continue;
            }
            if (rule.field === defaultPlaceholderFieldName || rule.operator === defaultPlaceholderOperatorName) {
                continue;
            }
            rules.push(this.#toNativeRule(rule));
        }
        return {
            combinator: group.combinator,
            ...(group.not ? { not: true } : {}),
            rules,
        };
    }
    // Same folds as the two other processors, so a stored rule reads the same whatever the
    // processor, and #restoreReopenedRules undoes them the same way when the form reopens.
    #toNativeRule(rule) {
        // 'valuesList' is stored as the equality it stands for.
        if (rule.operator === 'valuesList') {
            return { field: rule.field, operator: '=', value: rule.value };
        }
        let value = rule.value;
        // Same guards as the jsonLogic processor on a date field: a date left half-typed, or a
        // date string still held by a rule switched to an 'ndays' operator, is stored empty.
        if (['<=ndays', '>=ndays'].includes(rule.operator)) {
            value = isNaN(value) ? '' : value;
        } else if (this.#fieldsDate.includes(rule.field)) {
            value = this.#normalizeDateValue(rule);
        }
        if (listOperators.includes(rule.operator)) {
            value = this.#toStoredListValue(rule.field, value);
        }
        // The editor runs with listsAsArrays for the multiselect lists, which also hands the two
        // inputs of 'between' and 'notBetween' back as an array. They are stored as the
        // comma-separated pair they have always been, joined as the library joins it.
        if (['between', 'notBetween'].includes(rule.operator) && Array.isArray(value)) {
            value = joinWith(value, ',');
        }
        return { field: rule.field, operator: rule.operator, value };
    }
    #getDefaultQuery() {
        const isNullValueNumber = (value) => Array.isArray(value) && value.length === 2 && [null, 0].every(v => value.includes(v));
        const getFieldInOperation = (val) => {
            if (val[1].var && typeof(val[0]) === 'string') {
                return val[1].var;
            }
            return val[0].var;
        };
        const getOperatorInOperation = function(val) {
            if (val[1].var && typeof(val[0]) === 'string') {
                return 'contains';
            }
            if (isNullValueNumber(val[1])) {
                return 'null';
            }
            return 'in';
        };
        const getValueInOperation = function(val) {
            if (val[1].var && typeof(val[0]) === 'string') {
                return val[0];
            }
            if (isNullValueNumber(val[1])) {
                return null;
            }
            return convertCommaToNewline(val[1], getFieldInOperation(val));
        }
        // A field with values reopens its list in a multiselect: the array is kept whole, joining
        // it would split a value holding a comma on the way back.
        const convertCommaToNewline = (value, field) => {
            if (!Array.isArray(value) || this.#hasListValues(field)) {
                return value;
            }
            return value.join('\n');
        };

        // The 'parameterized' processor wraps the tree next to the SQL; every other stored value IS
        // the tree. Detected on the key, not on its truthiness: a tree stored as false or null (an
        // editor emptied before that was normalized to an empty object) would otherwise hand
        // parseJsonLogic the wrapper itself, which is not a JsonLogic node.
        const conditions = (null !== this.conditionsValue && 'object' === typeof this.conditionsValue)
            ? this.conditionsValue
            : {};
        const conditionTree = 'conditionTree' in conditions ? conditions.conditionTree : conditions;
        // A 'rules' key is the group of the native processor, reopened as it was stored; the two
        // other shapes are JsonLogic, parsed back into one. Told apart on the stored value rather
        // than on the processor option, so a query saved under one processor reopens under another
        // and is rewritten in the new format on the next save.
        if (null !== conditionTree && 'object' === typeof conditionTree && Array.isArray(conditionTree.rules)) {
            return this.#restoreReopenedRules(conditionTree);
        }
        return this.#restoreReopenedRules(parseJsonLogic(conditionTree, {
            jsonLogicOperations: {
                in: (val) => ({
                    field: getFieldInOperation(val),
                    operator: getOperatorInOperation(val),
                    value: getValueInOperation(val),
                }),
                notIn: (val) => ({
                    field: val[0].var,
                    operator: 'notIn',
                    value: convertCommaToNewline(val[1], val[0].var),
                }),
                notNull: (val) => ({
                    field: val[0].var,
                    operator: 'notNull',
                    value: '',
                }),
                regex: (val) => ({
                    field: val[0].var,
                    operator: 'regex',
                    value: this.#stripRegexDelimiters(val[1]),
                }),
                notRegex: (val) => ({
                    field: val[0].var,
                    operator: 'notRegex',
                    value: this.#stripRegexDelimiters(val[1]),
                }),
                '<=ndays': (val) => ({
                    field: val[0].var,
                    operator: '<=ndays',
                    value: val[1],
                }),
                '>=ndays': (val) => ({
                    field: val[0].var,
                    operator: '>=ndays',
                    value: val[1],
                }),
            }
        }));
    }

    // The tree is evaluated as JsonLogic, so a pattern needs its PCRE delimiters. A value that
    // already reads as one well-formed /pattern/flags — every inner slash escaped, nothing but
    // flags after the closing delimiter — was delimited by hand and is kept as typed. Anything
    // else is a raw body: its bare slashes are escaped first (and a trailing lone backslash is
    // doubled), because wrapping 'a/b' as-is would store '/a/b/iu', a pattern preg_match cannot
    // compile — matchesRegex() then reads as "never matches" while the SQL, built from the raw
    // value, does match.
    #delimitRegexPattern(value) {
        const raw = 'string' === typeof value ? value : String(value ?? '');
        if (/^\/(?:\\.|[^\\/])*\/[iums]*$/s.test(raw)) {
            return raw;
        }
        const escaped = raw.replace(/\\.|\/|\\$/gs, (piece) => {
            if ('/' === piece) {
                return '\\/';
            }
            if ('\\' === piece) {
                return '\\\\';
            }
            return piece;
        });
        return `/${escaped}/iu`;
    }

    // Inverse of what #delimitRegexPattern adds, so the editor shows what the user typed: the
    // exact '/…/iu' wrapping comes off and the escaped slashes come back. A pattern the user
    // delimited themselves (other flags, other shape) does not match and reaches them untouched,
    // which keeps the tree identical on the next save.
    #stripRegexDelimiters(value) {
        if ('string' !== typeof value) {
            return value;
        }
        const delimited = /^\/(.*)\/iu$/s.exec(value);
        if (null === delimited) {
            return value;
        }
        return delimited[1].replace(/\\./gs, (piece) => ('\\/' === piece ? '/' : piece));
    }

    // Undoes what saving folded into the tree, rule by rule. 'valuesList' is stored as a plain
    // equality, so the library reopens it as '=' with a text input, losing the select the value
    // was picked in — the equality means the same thing either way, and when the field declares
    // that very value among its own, the select is the right editor. An 'in' or 'notIn' list is
    // stored with the textarea's newlines folded into commas, so they are folded back (the
    // JsonLogic parse handler of 'in' already joins its list with newlines, which this leaves
    // untouched; the native tree and the JsonLogic 'notIn' hold the comma-separated string). On a
    // field with values the list goes to a multiselect instead, as an array, whatever its stored
    // shape: the comma-separated string of a list saved before the multiselect is split. The
    // other way round, an array stored for a field that no longer declares values (none in the
    // admin's locale, for instance) goes to the textarea, one value per line.
    #restoreReopenedRules(query) {
        if (!query || !Array.isArray(query.rules)) {
            return query;
        }
        return {
            ...query,
            rules: query.rules.map((rule) => {
                // A nested group. Anything else without an operator (the string of an independent
                // combinator, for instance) falls through untouched.
                if (rule && Array.isArray(rule.rules)) {
                    return this.#restoreReopenedRules(rule);
                }
                if (rule && listOperators.includes(rule.operator)
                    && (this.#hasListValues(rule.field) || Array.isArray(rule.value))) {
                    return { ...rule, value: this.#toListEditorValue(rule) };
                }
                if (rule && listOperators.includes(rule.operator) && 'string' === typeof rule.value) {
                    return { ...rule, value: rule.value.replaceAll(',', '\n') };
                }
                if (rule && '=' === rule.operator
                    && this.#isOperatorActive('valuesList', rule.field)
                    && (this.#fieldsValues[rule.field] ?? []).includes(rule.value)) {
                    return { ...rule, operator: 'valuesList' };
                }
                return rule;
            }),
        };
    }

    #getTranslations() {
        return {
            ...defaultTranslations,
            ...this.#getLabelsTranslation([
                'fields', 'operators', 'value', 'addRule', 'removeRule', 'addGroup', 'removeGroup',
            ]),
        };
    }

    #getLabelsTranslation(fields = null) {
        const labelsByLang = this.#labelsByLang[this.langValue] ?? this.#labelsByLang[this.#fallbackLang];
        // If no specific fields are requested, return all translations for the language
        if (!fields) {
            return labelsByLang;
        }
        // Otherwise, return only the requested fields
        let labels = {};
        fields.forEach((field) => {
            labels[field] = labelsByLang[field] || field;
        });
        return labels;
    }

    #getLabelTranslation(field) {
        const labelTranslation = this.#getLabelsTranslation([field]);
        return labelTranslation[field] || field;
    }
}
