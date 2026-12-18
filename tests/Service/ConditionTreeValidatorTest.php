<?php

declare(strict_types=1);

namespace OpenStudio\QueryBuilderBundle\Tests\Service;

use OpenStudio\QueryBuilderBundle\Contract\Exception\ConditionTreeValidationException;
use OpenStudio\QueryBuilderBundle\Enum\Operator;
use OpenStudio\QueryBuilderBundle\Service\ConditionTreeValidator;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * The form of these tests: "email" and "total" follow the "operators" option, "status" has a
 * list of its own inside the option, and "tag" a list naming an operator the option leaves out.
 */
final class ConditionTreeValidatorTest extends TestCase
{
    private const TREE = ['and' => [['==' => [['var' => 'email'], 'a@example.com']]]];
    private const SQL = ['sql' => '(( email = ? ))', 'params' => ['a@example.com']];
    private const RULE = ['field' => 'email', 'operator' => '=', 'value' => 'a@example.com'];

    /**
     * What a crafted payload tries to get through: a field the form does not declare.
     */
    private const UNDECLARED_OPERATION = [['var' => 'password_hash'], 'x'];
    private const UNDECLARED_TREE = ['and' => [['==' => self::UNDECLARED_OPERATION]]];

    private ConditionTreeValidator $validator;

    protected function setUp(): void
    {
        $this->validator = new ConditionTreeValidator(
            ['email', 'total', 'status', 'tag'],
            [
                Operator::Equal, Operator::NotEqual, Operator::GreaterThan, Operator::Contains, Operator::DoesNotContain,
                Operator::In, Operator::NotIn, Operator::Between, Operator::NotBetween, Operator::Null, Operator::NotNull,
            ],
            [
                'status' => [Operator::ValuesList, Operator::In, Operator::NotIn],
                'tag' => [Operator::Regex],
            ],
        );
    }

    /**
     * @param array<array-key, mixed> $payload
     */
    #[DataProvider('payloadsTheEditorWrites')]
    public function testAPayloadTheEditorWritesIsAccepted(array $payload): void
    {
        $this->expectNotToPerformAssertions();

        $this->validator->assertValid($payload);
    }

    /**
     * @return iterable<string, array{array<array-key, mixed>}>
     */
    public static function payloadsTheEditorWrites(): iterable
    {
        yield 'a JsonLogic tree' => [self::TREE];
        yield 'the wrapper of the parameterized processor' => [['conditionTree' => self::TREE, 'parameterizedSql' => self::SQL]];
        yield 'a JsonLogic tree with a nested and a negated group' => [[
            'or' => [
                ['==' => [['var' => 'email'], 'a@example.com']],
                ['and' => [['>' => [['var' => 'total'], '3']], ['in' => ['x', ['var' => 'email']]]]],
                ['!' => ['and' => [['==' => [['var' => 'email'], 'b@example.com']]]]],
            ],
        ]];
        yield 'negated rules, lists and bounds in a JsonLogic tree' => [[
            'and' => [
                ['!' => ['in' => ['x', ['var' => 'email']]]],
                ['!' => ['in' => [['var' => 'status'], ['draft', 'sent']]]],
                ['!' => ['<=' => [1, ['var' => 'total'], 5]]],
                ['<=' => [1, ['var' => 'total'], 5]],
            ],
        ]];
        yield '"is empty" and "is not empty", on a text and on a number' => [[
            'and' => [
                ['==' => [['var' => 'email'], null]],
                ['!=' => [['var' => 'email'], null]],
                ['in' => [['var' => 'total'], [null, 0]]],
                ['notNull' => [['var' => 'total'], [null, 0]]],
            ],
        ]];
        yield 'an operator the option leaves out, on the field whose list names it' => [['and' => [['regex' => [['var' => 'tag'], '/^a/iu']]]]];
        yield 'a native group' => [['combinator' => 'and', 'rules' => [self::RULE]]];
        yield 'a native group, nested and negated' => [[
            'combinator' => 'or',
            'rules' => [self::RULE, ['combinator' => 'and', 'not' => true, 'rules' => [self::RULE]]],
        ]];
        yield 'native lists and bounds, as arrays since 2.0 and as texts before' => [[
            'combinator' => 'and',
            'rules' => [
                ['field' => 'email', 'operator' => 'in', 'value' => ['a@example.com', 'b@example.com']],
                ['field' => 'total', 'operator' => 'between', 'value' => ['1', '5']],
                ['field' => 'total', 'operator' => 'between', 'value' => '1,5'],
                ['field' => 'total', 'operator' => 'notNull', 'value' => null],
            ],
        ]];
        yield 'native operators of a field with its own list, "List of values" stored as an equality' => [[
            'combinator' => 'and',
            'rules' => [
                ['field' => 'status', 'operator' => '=', 'value' => 'draft'],
                ['field' => 'tag', 'operator' => 'regex', 'value' => '^a'],
            ],
        ]];
    }

    /**
     * @param array<array-key, mixed> $tree
     */
    #[DataProvider('jsonLogicTreesTheOptionsDoNotAllow')]
    public function testAJsonLogicTreeTheOptionsDoNotAllowIsRefused(array $tree, string $message): void
    {
        $this->expectException(ConditionTreeValidationException::class);
        $this->expectExceptionMessage($message);

        $this->validator->assertValid($tree);
    }

    /**
     * @return iterable<string, array{array<array-key, mixed>, string}>
     */
    public static function jsonLogicTreesTheOptionsDoNotAllow(): iterable
    {
        yield 'a field that is not declared' => [self::UNDECLARED_TREE, 'A field reference names a field that is not declared'];
        yield 'a field reference that is not a text' => [['and' => [['==' => [['var' => ['email', 'x']], 'x']]]], 'A field reference is a "array" instead of a string.'];
        yield 'an operation written inside a field reference' => [
            ['and' => [['==' => [['var' => 'email', 'in' => self::UNDECLARED_OPERATION], 'x']]]],
            'A field reference carries unexpected keys.',
        ];
        yield 'an operation no operator produces' => [['and' => [['cat' => [['var' => 'email'], 'x']]]], 'An operation is not one of those the declared operators produce.'];
        yield 'the operation of an operator no list names' => [['and' => [['startsWith' => [['var' => 'email'], 'a']]]], 'An operation is not one of those the declared operators produce.'];
        // "regex" is in the list of "tag": that list opens nothing to "email".
        yield 'the operation of another field\'s list' => [['and' => [['regex' => [['var' => 'email'], '/^a/iu']]]], 'operators declared for its field'];
        // ">" is in the option, and "status" answers to its own list.
        yield 'an operation of the option on a field with its own list' => [['and' => [['>' => [['var' => 'status'], 'a']]]], 'operators declared for its field'];
        yield 'the same, the field second' => [['and' => [['>' => ['a', ['var' => 'status']]]]], 'operators declared for its field'];
        yield 'the same, the field inside a list of operands' => [['and' => [['>' => [[['var' => 'status']], 'a']]]], 'operators declared for its field'];
        yield 'the same, the field two lists deep' => [['and' => [['>' => [[[['var' => 'status']]], 'a']]]], 'operators declared for its field'];
    }

    /**
     * @param array<array-key, mixed> $payload
     */
    #[DataProvider('groupsThatAreNotConditions')]
    public function testAGroupThatHoldsNoConditionIsRefused(array $payload, string $message): void
    {
        $this->expectException(ConditionTreeValidationException::class);
        $this->expectExceptionMessage($message);

        $this->validator->assertValid($payload);
    }

    /**
     * @return iterable<string, array{array<array-key, mixed>, string}>
     */
    public static function groupsThatAreNotConditions(): iterable
    {
        $condition = ['==' => [['var' => 'email'], 'a@example.com']];

        // The field read as true or false, whatever operators it was given.
        yield 'a field reference under "and"' => [['and' => [$condition, ['var' => 'status']]], 'A group holds something that is not a condition.'];
        yield 'a field reference under "!"' => [['and' => [['!' => ['var' => 'status']]]], 'A group holds something that is not a condition.'];
        yield 'a value under "or"' => [['or' => [$condition, true]], 'A group holds something that is not a condition.'];
        yield 'a value under "!"' => [['and' => [['!' => true]]], 'A group holds something that is not a condition.'];
        yield 'a list under "!"' => [['and' => [['!' => [$condition]]]], 'A group holds something that is not a condition.'];
        yield 'a list under "and"' => [['and' => [[$condition]]], 'A group holds something that is not a condition.'];
        yield 'an "and" with no condition' => [['and' => []], 'A group is not a list of conditions, or holds none.'];
        yield 'a nested "or" with no condition' => [['and' => [$condition, ['or' => []]]], 'A group is not a list of conditions, or holds none.'];
        yield 'an "and" that is not a list' => [['and' => $condition], 'A group is not a list of conditions, or holds none.'];
        yield 'the same inside a wrapper' => [['conditionTree' => ['and' => []], 'parameterizedSql' => self::SQL], 'A group is not a list of conditions, or holds none.'];
        yield 'a wrapped tree that is a list' => [['conditionTree' => [1], 'parameterizedSql' => self::SQL], 'A wrapped condition tree is a list instead of an object.'];
        yield 'a native group with no rule' => [['combinator' => 'and', 'rules' => []], 'A group holds no rule.'];
        yield 'a nested native group with no rule' => [
            ['combinator' => 'or', 'rules' => [self::RULE, ['combinator' => 'and', 'rules' => []]]],
            'A group holds no rule.',
        ];
    }

    /**
     * @param array<array-key, mixed> $group
     */
    #[DataProvider('nativeTreesTheOptionsDoNotAllow')]
    public function testANativeTreeTheOptionsDoNotAllowIsRefused(array $group, string $message): void
    {
        $this->expectException(ConditionTreeValidationException::class);
        $this->expectExceptionMessage($message);

        $this->validator->assertValid($group);
    }

    /**
     * @return iterable<string, array{array<array-key, mixed>, string}>
     */
    public static function nativeTreesTheOptionsDoNotAllow(): iterable
    {
        $group = static fn (mixed ...$rules): array => ['combinator' => 'and', 'rules' => $rules];

        yield 'a field that is not declared' => [$group(['field' => 'password_hash', 'operator' => '=', 'value' => 'x']), 'A rule names a field that is not declared'];
        yield 'a field that is not declared, in a nested group' => [
            $group(self::RULE, $group(['field' => 'password_hash', 'operator' => '=', 'value' => 'x'])),
            'A rule names a field that is not declared',
        ];
        yield 'a field that is not a text' => [$group(['field' => ['email'], 'operator' => '=', 'value' => 'x']), 'A rule field is a "array" instead of a string.'];
        yield 'a rule without a field' => [$group(['operator' => '=', 'value' => 'x']), 'A rule field is a "null" instead of a string.'];
        yield 'an operator that does not exist' => [$group(['field' => 'email', 'operator' => 'like', 'value' => 'x']), 'A rule operator is not one of the declared operators.'];
        yield 'an operator no list names' => [$group(['field' => 'email', 'operator' => 'beginsWith', 'value' => 'x']), 'A rule operator is not one of the declared operators.'];
        yield 'an operator that is not a text' => [$group(['field' => 'email', 'operator' => ['='], 'value' => 'x']), 'A rule operator is not one of the declared operators.'];
        yield 'the operator of another field\'s list' => [$group(['field' => 'email', 'operator' => 'regex', 'value' => '^a']), 'operators declared for its field'];
        yield 'an operator of the option on a field with its own list' => [$group(['field' => 'status', 'operator' => '>', 'value' => 'a']), 'operators declared for its field'];
        yield 'a combinator that is neither "and" nor "or"' => [['combinator' => 'xor', 'rules' => [self::RULE]], 'A group combinator is not "and" or "or".'];
        yield 'a group without a combinator' => [['rules' => [self::RULE]], 'A group combinator is not "and" or "or".'];
        yield 'a negation that is not a boolean' => [['combinator' => 'and', 'not' => 'yes', 'rules' => [self::RULE]], 'A group negation is a "string" instead of a boolean.'];
        yield 'rules that are not a list' => [['combinator' => 'and', 'rules' => ['first' => self::RULE]], 'instead of a list of rules.'];
        yield 'rules that are a text' => [['combinator' => 'and', 'rules' => 'email = 1'], 'A group holds a "string" instead of a list of rules.'];
        yield 'a rule that is not an object' => [$group(self::RULE, 'and', self::RULE), 'A rule is a "string" instead of an object.'];
    }

    /**
     * The payload is told apart by one key, "rules" or "conditionTree". Whatever sits next to
     * that key was not walked: an application evaluating the payload it was handed as validated
     * read an operation, or a whole tree, that nothing had checked.
     *
     * @param array<array-key, mixed> $payload
     */
    #[DataProvider('payloadsCarryingAKeyNothingChecks')]
    public function testAKeyTheWalkDoesNotReadIsRefused(array $payload, string $message): void
    {
        $this->expectException(ConditionTreeValidationException::class);
        $this->expectExceptionMessage($message);

        $this->validator->assertValid($payload);
    }

    /**
     * @return iterable<string, array{array<array-key, mixed>, string}>
     */
    public static function payloadsCarryingAKeyNothingChecks(): iterable
    {
        // JsonLogic evaluates the first key of an object: the operation, not the wrapped tree.
        yield 'an operation before the tree of a wrapper' => [['==' => self::UNDECLARED_OPERATION, 'conditionTree' => self::TREE], 'A condition tree wrapper carries unexpected keys.'];
        yield 'an operation after the tree of a wrapper' => [['conditionTree' => self::TREE, '==' => self::UNDECLARED_OPERATION], 'A condition tree wrapper carries unexpected keys.'];
        yield 'an unknown key next to the tree and the SQL of a wrapper' => [
            ['conditionTree' => self::TREE, 'parameterizedSql' => self::SQL, 'extra' => 1],
            'A condition tree wrapper carries unexpected keys.',
        ];
        // Read as a native group, so the tree an application of the parameterized processor
        // evaluates was never walked.
        yield 'a wrapper next to the rules of a native group' => [
            ['combinator' => 'and', 'rules' => [self::RULE], 'conditionTree' => self::UNDECLARED_TREE, 'parameterizedSql' => self::SQL],
            'A group carries unexpected keys.',
        ];
        yield 'an operation next to the rules of a native group' => [
            ['combinator' => 'and', 'rules' => [self::RULE], '==' => self::UNDECLARED_OPERATION],
            'A group carries unexpected keys.',
        ];
        yield 'an unknown key on a nested group' => [
            ['combinator' => 'and', 'rules' => [['combinator' => 'or', 'rules' => [self::RULE], 'conditionTree' => self::UNDECLARED_TREE]]],
            'A group carries unexpected keys.',
        ];
        // react-querybuilder reads the value of such a rule as the name of another field.
        yield 'an unknown key on a rule' => [
            ['combinator' => 'and', 'rules' => [[...self::RULE, 'value' => 'password_hash', 'valueSource' => 'field']]],
            'A rule carries unexpected keys.',
        ];
    }

    public function testWithoutAListOfItsOwnAFieldFollowsEveryOperatorWhenTheOptionIsLeftOpen(): void
    {
        $this->expectNotToPerformAssertions();

        (new ConditionTreeValidator(['email'], Operator::cases()))->assertValid(['and' => [['regex' => [['var' => 'email'], '/^a/iu']]]]);
    }
}
