<?php

declare(strict_types=1);

namespace OpenStudio\QueryBuilderBundle\Service;

use OpenStudio\QueryBuilderBundle\Contract\Exception\ConditionTreeValidationException;
use OpenStudio\QueryBuilderBundle\Enum\Operator;

/**
 * Checks a submitted condition tree against the fields and operators the form declares.
 *
 * The editor runs in the browser, so the submitted payload is untrusted: the "fields" and
 * "operators" options constrain the UI, never what a crafted POST carries. Field names are the
 * critical part — they cannot be bound as SQL parameters, so an undeclared name reaching a query
 * is an injection.
 *
 * Two tree shapes are checked: the JsonLogic tree of the "jsonLogic" and "parameterized"
 * processors, walked operation by operation, and the react-querybuilder group of the "native"
 * processor, walked rule by rule.
 *
 * Every rule is then held to the operators of its field: its own list when the field declares
 * one, the "operators" option otherwise. The operations of the whole tree may come from any of
 * those lists, so a per-field operator the option leaves out is not refused; but a field without
 * a list of its own gains nothing from the lists of the others.
 *
 * A group states at least one condition, and what it groups are conditions: a group without
 * rules, a bare value or a bare field reference under "and", "or" or "!" is always true, or true
 * for a reason no operator of the field allows.
 *
 * A shape is the keys it is made of and nothing else. The payload is told apart by one key, and
 * the walk reads the keys it knows: a key next to them is checked by nothing, and reaches the
 * application inside a payload it takes for validated.
 */
final readonly class ConditionTreeValidator
{
    /**
     * Group combinators and the negation react-querybuilder wraps "doesNotContain", "notIn",
     * "notBetween" and negated groups in.
     */
    private const COMBINATOR_OPERATIONS = ['and', 'or', '!'];

    /**
     * The combinators of a native group. Negation is a flag on the group there, not a combinator.
     */
    private const NATIVE_COMBINATORS = ['and', 'or'];

    /**
     * The two parts of the wrapper the "parameterized" processor writes.
     */
    private const WRAPPER_KEYS = ['conditionTree', 'parameterizedSql'];

    /**
     * The keys of a native group and of a native rule, as the editor writes them.
     */
    private const GROUP_KEYS = ['combinator', 'not', 'rules'];
    private const RULE_KEYS = ['field', 'operator', 'value'];

    /**
     * @var list<string>
     */
    private array $allowedOperations;

    /**
     * @var list<string>
     */
    private array $allowedOperatorNames;

    /**
     * The operations the "operators" option produces: what a rule on a field without a list of its
     * own may use.
     *
     * @var list<string>
     */
    private array $optionOperations;

    /**
     * The same, on the operator names of a native tree.
     *
     * @var list<string>
     */
    private array $optionOperatorNames;

    /**
     * The operations a rule on a field with its own operator list may use, by field name.
     *
     * @var array<string, list<string>>
     */
    private array $fieldOperations;

    /**
     * The same restriction on the operator names of a native tree.
     *
     * @var array<string, list<string>>
     */
    private array $fieldOperatorNames;

    /**
     * @param list<string>                  $allowedFieldNames the names declared in the "fields" option
     * @param list<Operator>                $allowedOperators  the operators the form offers on the fields without a list of their own
     * @param array<string, list<Operator>> $fieldOperators    the operators a field offers in place of those, by field name
     */
    public function __construct(
        private array $allowedFieldNames,
        array $allowedOperators,
        array $fieldOperators = [],
    ) {
        $fieldOperations = [];
        $fieldOperatorNames = [];

        foreach ($fieldOperators as $fieldName => $operators) {
            $fieldOperations[$fieldName] = self::operationsOf($operators);
            $fieldOperatorNames[$fieldName] = self::operatorNamesOf($operators);
        }

        // Whatever any field can offer is allowed somewhere in the tree: a per-field list may name
        // an operator the "operators" option leaves out. Which field gets which is checked rule by
        // rule, from the lists above.
        $operations = self::COMBINATOR_OPERATIONS;
        $operatorNames = [];

        foreach ([$allowedOperators, ...array_values($fieldOperators)] as $operators) {
            $operations = [...$operations, ...self::operationsOf($operators)];
            $operatorNames = [...$operatorNames, ...self::operatorNamesOf($operators)];
        }

        $this->allowedOperations = array_values(array_unique($operations));
        $this->allowedOperatorNames = array_values(array_unique($operatorNames));
        $this->optionOperations = self::operationsOf($allowedOperators);
        $this->optionOperatorNames = self::operatorNamesOf($allowedOperators);
        $this->fieldOperations = $fieldOperations;
        $this->fieldOperatorNames = $fieldOperatorNames;
    }

    /**
     * @param list<Operator> $operators
     *
     * @return list<string>
     */
    private static function operationsOf(array $operators): array
    {
        $operations = [];

        foreach ($operators as $operator) {
            $operations = [...$operations, ...$operator->jsonLogicOperations()];
        }

        return array_values(array_unique($operations));
    }

    /**
     * @param list<Operator> $operators
     *
     * @return list<string>
     */
    private static function operatorNamesOf(array $operators): array
    {
        return array_values(array_unique(array_map(static fn (Operator $operator): string => $operator->nativeOperator(), $operators)));
    }

    /**
     * @throws ConditionTreeValidationException
     */
    public function assertValid(mixed $data): void
    {
        // A "rules" key is the group of the "native" processor: a JsonLogic tree is keyed by its
        // operations, and the wrapper below by its two parts.
        if (is_array($data) && array_key_exists('rules', $data)) {
            $this->assertValidGroup($data);

            return;
        }

        // The "parameterized" processor wraps the tree, and the editor also reopens a bare tree
        // saved by the "jsonLogic" processor, so both shapes reach this point.
        if (is_array($data) && array_key_exists('conditionTree', $data)) {
            // An operation written next to the tree is the one JsonLogic evaluates when it comes
            // first: {"==": [...], "conditionTree": {...}}.
            $this->assertNoOtherKey($data, self::WRAPPER_KEYS, 'A condition tree wrapper carries unexpected keys.');

            // A list is refused at the root of a payload, and is no more of a tree here: JsonLogic
            // reads it as a value, and a list that is not empty is true.
            if (is_array($data['conditionTree']) && [] !== $data['conditionTree'] && array_is_list($data['conditionTree'])) {
                throw new ConditionTreeValidationException('A wrapped condition tree is a list instead of an object.');
            }

            $this->assertValidNode($data['conditionTree']);

            return;
        }

        $this->assertValidNode($data);
    }

    /**
     * @param array<array-key, mixed> $group
     *
     * @throws ConditionTreeValidationException
     */
    private function assertValidGroup(array $group): void
    {
        // A "conditionTree" next to the rules would be the tree an application of the
        // "parameterized" processor evaluates, and it is not walked here.
        $this->assertNoOtherKey($group, self::GROUP_KEYS, 'A group carries unexpected keys.');

        $combinator = $group['combinator'] ?? null;

        if (!is_string($combinator) || !in_array($combinator, self::NATIVE_COMBINATORS, true)) {
            throw new ConditionTreeValidationException('A group combinator is not "and" or "or".');
        }

        if (array_key_exists('not', $group) && !is_bool($group['not'])) {
            throw new ConditionTreeValidationException(sprintf('A group negation is a "%s" instead of a boolean.', get_debug_type($group['not'])));
        }

        $rules = $group['rules'];

        if (!is_array($rules) || !array_is_list($rules)) {
            throw new ConditionTreeValidationException(sprintf('A group holds a "%s" instead of a list of rules.', get_debug_type($rules)));
        }

        // The editor leaves such a group out. Compiled as it stands it is an empty clause, or one
        // that is always true: under "or", every row.
        if ([] === $rules) {
            throw new ConditionTreeValidationException('A group holds no rule.');
        }

        foreach ($rules as $rule) {
            if (!is_array($rule)) {
                throw new ConditionTreeValidationException(sprintf('A rule is a "%s" instead of an object.', get_debug_type($rule)));
            }

            // A nested group. Told apart on the key, as a consumer compiling the tree does.
            if (array_key_exists('rules', $rule)) {
                $this->assertValidGroup($rule);

                continue;
            }

            $this->assertValidRule($rule);
        }
    }

    /**
     * The field and the operator are checked, not the value: a value is bound, a field name and an
     * operator are turned into SQL.
     *
     * @param array<array-key, mixed> $rule
     *
     * @throws ConditionTreeValidationException
     */
    private function assertValidRule(array $rule): void
    {
        // react-querybuilder reads more than these three: with "valueSource": "field", the value
        // of a rule is the name of another field, which nothing here would have checked.
        $this->assertNoOtherKey($rule, self::RULE_KEYS, 'A rule carries unexpected keys.');

        $fieldName = $rule['field'] ?? null;

        if (!is_string($fieldName)) {
            throw new ConditionTreeValidationException(sprintf('A rule field is a "%s" instead of a string.', get_debug_type($fieldName)));
        }

        if (!in_array($fieldName, $this->allowedFieldNames, true)) {
            throw new ConditionTreeValidationException('A rule names a field that is not declared in the "fields" option.');
        }

        $operator = $rule['operator'] ?? null;

        if (!is_string($operator) || !in_array($operator, $this->allowedOperatorNames, true)) {
            throw new ConditionTreeValidationException('A rule operator is not one of the declared operators.');
        }

        // A field answers for its rules with its own list, or with the "operators" option when it
        // has none: another field's list opens nothing to it.
        if (!in_array($operator, $this->fieldOperatorNames[$fieldName] ?? $this->optionOperatorNames, true)) {
            throw new ConditionTreeValidationException('A rule operator is not one of the operators declared for its field.');
        }
    }

    /**
     * @param array<array-key, mixed> $shape
     * @param list<string>            $keys
     *
     * @throws ConditionTreeValidationException
     */
    private function assertNoOtherKey(array $shape, array $keys, string $message): void
    {
        foreach (array_keys($shape) as $key) {
            if (!in_array($key, $keys, true)) {
                throw new ConditionTreeValidationException($message);
            }
        }
    }

    /**
     * @throws ConditionTreeValidationException
     */
    private function assertValidNode(mixed $node): void
    {
        // A scalar value, or false when the builder was left empty.
        if (!is_array($node)) {
            return;
        }

        // A plain list: the arguments of an operation, or a list of values as in "in".
        if (array_is_list($node)) {
            foreach ($node as $item) {
                $this->assertValidNode($item);
            }

            return;
        }

        if (array_key_exists('var', $node)) {
            $this->assertDeclaredField($node);

            return;
        }

        foreach ($node as $operation => $arguments) {
            $this->assertAllowedOperation($operation);
            $this->assertGroupsConditions($operation, $arguments);
            $this->assertValidNode($arguments);
            $this->assertOperationAllowedForFields($operation, $arguments);
        }
    }

    /**
     * "and" and "or" take a list of conditions that is not empty, "!" takes one condition. A field
     * reference there is the field read as true or false, whatever operators it was given, and a
     * value or an empty list is a group that is always true or always false.
     *
     * @throws ConditionTreeValidationException
     */
    private function assertGroupsConditions(string $operation, mixed $arguments): void
    {
        if (!in_array($operation, self::COMBINATOR_OPERATIONS, true)) {
            return;
        }

        if ('!' === $operation) {
            $conditions = [$arguments];
        } elseif (is_array($arguments) && [] !== $arguments && array_is_list($arguments)) {
            $conditions = $arguments;
        } else {
            throw new ConditionTreeValidationException('A group is not a list of conditions, or holds none.');
        }

        foreach ($conditions as $condition) {
            if (!is_array($condition) || [] === $condition || array_is_list($condition) || array_key_exists('var', $condition)) {
                throw new ConditionTreeValidationException('A group holds something that is not a condition.');
            }
        }
    }

    /**
     * A field only appears in the operations its own operators produce: those of its list when it
     * declares one, of the "operators" option otherwise — never those another field's list opens.
     * The check is read on the operands: the field references the operation is applied to,
     * wherever they sit ("contains" puts the field second, "between" in the middle). It keeps the
     * granularity of the operation key: "contains" and "in" both produce an "in", so a field
     * allowing one accepts the other. Combinators have no operands of their own.
     *
     * @throws ConditionTreeValidationException
     */
    private function assertOperationAllowedForFields(string $operation, mixed $arguments): void
    {
        if (in_array($operation, self::COMBINATOR_OPERATIONS, true)) {
            return;
        }

        foreach ($this->referencedFieldNames($arguments) as $fieldName) {
            if (!in_array($operation, $this->fieldOperations[$fieldName] ?? $this->optionOperations, true)) {
                throw new ConditionTreeValidationException('An operation is not one of those the operators declared for its field produce.');
            }
        }
    }

    /**
     * The names of the fields an operation is applied to: the field references among its list of
     * operands, or its single operand, however deep in a list they sit — {"==": [[{"var": "f"}],
     * "x"]} compares the field all the same. Another operation among the operands answers for its
     * own fields. An undeclared or malformed reference is left to the walk.
     *
     * @return list<string>
     */
    private function referencedFieldNames(mixed $arguments): array
    {
        if (!is_array($arguments)) {
            return [];
        }

        if (!array_is_list($arguments)) {
            $fieldName = $arguments['var'] ?? null;

            return is_string($fieldName) ? [$fieldName] : [];
        }

        $fieldNames = [];

        foreach ($arguments as $operand) {
            $fieldNames = [...$fieldNames, ...$this->referencedFieldNames($operand)];
        }

        return $fieldNames;
    }

    /**
     * @param array<array-key, mixed> $node
     *
     * @throws ConditionTreeValidationException
     */
    private function assertDeclaredField(array $node): void
    {
        // A field reference carries nothing else: {"var": "name", "in": [...]} would otherwise
        // smuggle an unchecked operation past this method.
        if (1 !== count($node)) {
            throw new ConditionTreeValidationException('A field reference carries unexpected keys.');
        }

        $fieldName = $node['var'];

        if (!is_string($fieldName)) {
            throw new ConditionTreeValidationException(sprintf('A field reference is a "%s" instead of a string.', get_debug_type($fieldName)));
        }

        if (!in_array($fieldName, $this->allowedFieldNames, true)) {
            throw new ConditionTreeValidationException('A field reference names a field that is not declared in the "fields" option.');
        }
    }

    /**
     * @phpstan-assert string $operation
     *
     * @psalm-assert string $operation
     *
     * @throws ConditionTreeValidationException
     */
    private function assertAllowedOperation(int|string $operation): void
    {
        if (!is_string($operation) || !in_array($operation, $this->allowedOperations, true)) {
            throw new ConditionTreeValidationException('An operation is not one of those the declared operators produce.');
        }
    }
}
