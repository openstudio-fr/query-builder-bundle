<?php

declare(strict_types=1);

namespace OpenStudio\QueryBuilderBundle\Tests\Form;

use OpenStudio\QueryBuilderBundle\Enum\Operator;
use OpenStudio\QueryBuilderBundle\Form\JsonDataTransformer;
use OpenStudio\QueryBuilderBundle\Service\ConditionTreeValidator;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Form\Exception\TransformationFailedException;

/**
 * The path a submitted payload takes: the hidden input, the transformer, the validator.
 */
final class JsonDataTransformerTest extends TestCase
{
    private const TREE = '{"and":[{"==":[{"var":"email"},"a@example.com"]}]}';
    private const UNDECLARED_TREE = '{"and":[{"==":[{"var":"password_hash"},"x"]}]}';

    private JsonDataTransformer $transformer;

    protected function setUp(): void
    {
        $this->transformer = new JsonDataTransformer(new ConditionTreeValidator(['email'], Operator::cases()));
    }

    public function testASubmittedTreeBecomesTheFieldData(): void
    {
        self::assertSame(
            ['and' => [['==' => [['var' => 'email'], 'a@example.com']]]],
            $this->transformer->reverseTransform(self::TREE),
        );
    }

    /**
     * "No condition" is null whatever the processor wrote it as: the neutral SQL that comes with
     * an empty tree never reaches the application.
     */
    #[DataProvider('payloadsThatStateNoCondition')]
    public function testAPayloadThatStatesNoConditionIsNull(mixed $submitted): void
    {
        self::assertNull($this->transformer->reverseTransform($submitted));
    }

    /**
     * @return iterable<string, array{mixed}>
     */
    public static function payloadsThatStateNoCondition(): iterable
    {
        yield 'nothing submitted' => [null];
        yield 'an empty text' => [''];
        yield 'the empty object of an emptied editor' => ['{}'];
        yield 'an empty list' => ['[]'];
        yield 'null' => ['null'];
        yield 'false' => ['false'];
        yield 'an empty JSON text' => ['""'];
        yield 'a wrapper around an empty tree and its neutral SQL' => ['{"conditionTree":{},"parameterizedSql":{"sql":"(1 = 1)","params":[]}}'];
        yield 'a wrapper around the false of an editor emptied before 1.1' => ['{"conditionTree":false,"parameterizedSql":{"sql":"(1 = 1)","params":[]}}'];
        yield 'a wrapper without its tree' => ['{"parameterizedSql":{"sql":"(1 = 1)","params":[]}}'];
        yield 'a native group emptied of its rules' => ['{"combinator":"and","rules":[]}'];
    }

    #[DataProvider('payloadsThatAreNotAQuery')]
    public function testAPayloadThatIsNotAQueryIsAFormError(string $submitted): void
    {
        $this->expectException(TransformationFailedException::class);

        $this->transformer->reverseTransform($submitted);
    }

    /**
     * @return iterable<string, array{string}>
     */
    public static function payloadsThatAreNotAQuery(): iterable
    {
        yield 'a text that is not JSON' => ['{"and":'];
        yield 'a number' => ['42'];
        yield 'a text' => ['"abc"'];
        yield 'a list' => ['[1,2]'];
        yield 'a tree on a field that is not declared' => [self::UNDECLARED_TREE];
        yield 'an operation next to a valid tree' => ['{"==":[{"var":"password_hash"},"x"],"conditionTree":'.self::TREE.'}'];
        yield 'a wrapper next to a valid native group' => [
            '{"combinator":"and","rules":[{"field":"email","operator":"=","value":"a@example.com"}],'
            .'"conditionTree":'.self::UNDECLARED_TREE.',"parameterizedSql":{"sql":"(1 = 1)","params":[]}}',
        ];
        yield 'a wrapped tree that is a list' => ['{"conditionTree":[1],"parameterizedSql":{"sql":"(1 = 1)","params":[]}}'];
        yield 'a nested native group with no rule' => ['{"combinator":"and","rules":[{"combinator":"or","rules":[]}]}'];
    }

    public function testTheMessageShownToTheUserSaysNothingOfThePayload(): void
    {
        try {
            $this->transformer->reverseTransform(self::UNDECLARED_TREE);
            self::fail('The tree names a field that is not declared.');
        } catch (TransformationFailedException $exception) {
            self::assertSame('The submitted query is invalid.', $exception->getInvalidMessage());
        }
    }

    public function testWithoutAValidatorOnlyTheShapeOfThePayloadIsChecked(): void
    {
        $transformer = new JsonDataTransformer();

        self::assertSame(['and' => [['==' => [['var' => 'password_hash'], 'x']]]], $transformer->reverseTransform(self::UNDECLARED_TREE));

        $this->expectException(TransformationFailedException::class);

        $transformer->reverseTransform('42');
    }

    public function testTheFieldDataIsRenderedAsJsonAndNothingAsAnEmptyObject(): void
    {
        self::assertSame('{}', $this->transformer->transform(null));
        self::assertSame('{}', $this->transformer->transform([]));
        self::assertSame(self::TREE, $this->transformer->transform(['and' => [['==' => [['var' => 'email'], 'a@example.com']]]]));
    }

    public function testAFieldDataThatCannotBeWrittenAsJsonIsATransformationFailure(): void
    {
        $this->expectException(TransformationFailedException::class);

        // A byte sequence that is not UTF-8.
        $this->transformer->transform(['and' => [['==' => [['var' => 'email'], "\xB1\x31"]]]]);
    }
}
