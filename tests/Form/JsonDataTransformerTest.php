<?php

declare(strict_types=1);

namespace OpenStudio\QueryBuilderBundle\Tests\Form;

use OpenStudio\QueryBuilderBundle\Enum\Operator;
use OpenStudio\QueryBuilderBundle\Form\JsonDataTransformer;
use OpenStudio\QueryBuilderBundle\Service\ConditionTreeValidator;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Form\Exception\TransformationFailedException;

/**
 * The path a submitted payload takes: the hidden input, the transformer, the validator.
 */
final class JsonDataTransformerTest extends TestCase
{
    private const TREE = '{"and":[{"==":[{"var":"email"},"a@example.com"]}]}';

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

    public function testAnOperationSubmittedNextToAValidTreeNeverReachesTheModel(): void
    {
        $this->expectException(TransformationFailedException::class);

        $this->transformer->reverseTransform('{"==":[{"var":"password_hash"},"x"],"conditionTree":'.self::TREE.'}');
    }

    public function testAWrapperSubmittedNextToAValidNativeGroupNeverReachesTheModel(): void
    {
        $this->expectException(TransformationFailedException::class);

        $this->transformer->reverseTransform(
            '{"combinator":"and","rules":[{"field":"email","operator":"=","value":"a@example.com"}],'
            .'"conditionTree":{"and":[{"==":[{"var":"password_hash"},"x"]}]},"parameterizedSql":{"sql":"(1 = 1)","params":[]}}'
        );
    }
}
