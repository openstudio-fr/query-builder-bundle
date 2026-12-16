<?php

declare(strict_types=1);

namespace OpenStudio\QueryBuilderBundle\Tests\Service;

use OpenStudio\QueryBuilderBundle\Contract\Exception\ConditionTreeValidationException;
use OpenStudio\QueryBuilderBundle\Enum\Operator;
use OpenStudio\QueryBuilderBundle\Service\ConditionTreeValidator;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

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
        $this->validator = new ConditionTreeValidator(['email', 'total'], Operator::cases());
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
    }

    public function testAnOperationOnAnUndeclaredFieldIsRefused(): void
    {
        $this->expectException(ConditionTreeValidationException::class);

        $this->validator->assertValid(self::UNDECLARED_TREE);
    }

    /**
     * The payload is told apart by one key, "rules" or "conditionTree". Whatever sits next to
     * that key was not walked: an application evaluating the payload it was handed as validated
     * read an operation, or a whole tree, that nothing had checked.
     *
     * @param array<array-key, mixed> $payload
     */
    #[DataProvider('payloadsCarryingAKeyNothingChecks')]
    public function testAKeyTheWalkDoesNotReadIsRefused(array $payload): void
    {
        $this->expectException(ConditionTreeValidationException::class);

        $this->validator->assertValid($payload);
    }

    /**
     * @return iterable<string, array{array<array-key, mixed>}>
     */
    public static function payloadsCarryingAKeyNothingChecks(): iterable
    {
        // JsonLogic evaluates the first key of an object: the operation, not the wrapped tree.
        yield 'an operation before the tree of a wrapper' => [['==' => self::UNDECLARED_OPERATION, 'conditionTree' => self::TREE]];
        yield 'an operation after the tree of a wrapper' => [['conditionTree' => self::TREE, '==' => self::UNDECLARED_OPERATION]];
        yield 'an unknown key next to the tree and the SQL of a wrapper' => [['conditionTree' => self::TREE, 'parameterizedSql' => self::SQL, 'extra' => 1]];
        // Read as a native group, so the tree an application of the parameterized processor
        // evaluates was never walked.
        yield 'a wrapper next to the rules of a native group' => [[
            'combinator' => 'and',
            'rules' => [self::RULE],
            'conditionTree' => self::UNDECLARED_TREE,
            'parameterizedSql' => self::SQL,
        ]];
        yield 'an operation next to the rules of a native group' => [['combinator' => 'and', 'rules' => [self::RULE], '==' => self::UNDECLARED_OPERATION]];
        yield 'an unknown key on a nested group' => [[
            'combinator' => 'and',
            'rules' => [['combinator' => 'or', 'rules' => [self::RULE], 'conditionTree' => self::UNDECLARED_TREE]],
        ]];
        // react-querybuilder reads the value of such a rule as the name of another field.
        yield 'an unknown key on a rule' => [['combinator' => 'and', 'rules' => [[...self::RULE, 'value' => 'password_hash', 'valueSource' => 'field']]]];
    }
}
