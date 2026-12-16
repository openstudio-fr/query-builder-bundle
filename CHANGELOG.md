# Changelog

All notable changes to this bundle are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.0.0] - 2026-12-15

What the editor stores changes for the rules a user has not completed and, under the `native` processor, for lists and bounds. Stored values are not migrated on their own, see [Upgrading from 1.x](README.md#upgrading-from-1x).

### Changed

- A rule the user has not completed is no longer stored, whatever the processor. It stays in the editor and is left out of the hidden input, with any group it leaves empty. A rule is incomplete when its operator cannot work with the value it holds: a "List of values" select left on "------", an `in` or `notIn` with no value (or, on a `Date` or `Number` field, with a value that is not a whole date or a decimal number), a `between` or `notBetween` without its two bounds (two whole dates on a `Date` field), a `<=ndays` or `>=ndays` without a number, a `contains`, `doesNotContain`, `beginsWith`, `endsWith`, `regex` or `notRegex` with an empty text, and any other operator with an empty value on a `Date` or `Number` field. `null` and `notNull` need no value, `0` and an unchecked box are values, and an empty text is still stored under `=` and `!=`, since "is equal to" an empty string is a condition. Until now these rules were stored and did not mean the same thing from one output to the next: an emptied `in` was `{"in": [..., []]}` in the tree, which matches nothing, and was missing from the SQL, which then matched every row, and a "List of values" set back to "------" was stored as an equality with `~`. A query with nothing complete in it gives `null`, like an empty editor.
- Under the `native` processor, an `in` or `notIn` list is always an array, typed in a textarea or picked in a multiselect, and the bounds of `between` and `notBetween` are an array of two values. They were a comma-separated string, except for a multiselect list since 1.2.0. An application that reads the native tree has to accept the arrays, and the strings for as long as trees saved before 2.0 remain. The JsonLogic tree and the SQL already carried a list and bounds value by value: that form does not change, and what does change in the SQL is listed below.
- Two numeric bounds typed the wrong way round are stored in ascending order under the three processors. The JsonLogic tree already read `between 5 and 1` as 1 to 5, while the SQL parameters and the native tree kept `5, 1`, which matches nothing.
- Under the `parameterized` processor, `contains`, `doesNotContain`, `beginsWith` and `endsWith` are written `like ? escape '!'` (`not like` for `doesNotContain`), and a `%`, a `_` or a `!` typed by the user is prefixed with `!` in the bound parameter. The text is matched as typed, as it already was when the JsonLogic tree is evaluated: `contains 50%` matched every value holding "50" in the SQL. The clause reads the same on MySQL, MariaDB, PostgreSQL and SQLite.
- Under the `native` processor, a `null` or `notNull` rule stores `null` as its value. It kept whatever the rule held before its operator changed.
- React Query Builder is pinned to 8.29.2 (`react-querybuilder`, `@react-querybuilder/core`, `@react-querybuilder/bootstrap` and `@react-querybuilder/dnd`, previously 8.23.1) and React to 19.3.1 (previously 19.2.8). The peer dependencies ask for `^8.29.2`.

### Added

- An incomplete rule carries a note next to its remove button, "This rule is incomplete" ("Cette règle est incomplète" in French), so the user sees which rules will not be stored. The note goes as soon as the rule is completed.
- PHPUnit tests cover the validation of a submitted tree (`vendor/bin/phpunit`), and CI runs them.
- Integration tests run the Stimulus controller under jsdom for the three processors (`npm ci`, then `npm run test:integration`), in a CI job of their own. The root `package.json` only serves them. Neither the tests nor that manifest are part of the archive Composer installs.

### Fixed

- Under the `parameterized` processor, a group left without rules inside a query wrote `(1 = 1)` into the SQL while the tree left the group out: `a = 1 OR (an empty group)` gave `( a = ? ) or (1 = 1)`, every row, next to a tree that says `a = 1`. Empty groups are left out before any output is formatted, and the neutral `(1 = 1)` no longer appears in what the editor stores.
- A `<=ndays` or `>=ndays` rule still holding the date of its previous operator stored an empty value in the tree and that date in the SQL parameters. The rule is now incomplete and left out of both.
- `beginsWith`, `endsWith`, `regex` and `notRegex` with an empty text matched nothing when the tree was evaluated and every row with a value in the SQL. Such a rule is now incomplete and left out of both.
- Under the `parameterized` processor, the pattern of a `regex` or `notRegex` rule was put in lower case by the SQL itself (`regexp lower(?)`), escape sequences included: `\D`, `\S`, `\W`, `\B` and `\P{…}` became `\d`, `\s`, `\w`, `\b` and `\p{…}`, which mean the opposite. `^\D+$` matched the values made of digits only in the SQL, and the values holding none when the tree was evaluated. The fragment is now `lower(field) regexp ?` (`not regexp` for `notRegex`) and the pattern is bound in lower case with its escape sequences as typed.
- The editor no longer logs React's "unique key" warning in development builds.
- An equality with `~` stored before 2.0 on a field with `values` reopens as the "List of values" select left on "------" that it was, and is left out at the next save.

### Security

- The validation of a submitted tree read the keys it knew and refused nothing on the others. An operation written next to the tree of the `parameterized` object (`{"==": [...], "conditionTree": {...}}`, the operation being the one JsonLogic evaluates when it comes first), a `conditionTree` written next to the `rules` of a native group, or a `valueSource` on a native rule went through unchecked, on fields the form does not declare, inside a payload the application takes for validated. The `parameterized` object now holds `conditionTree` and `parameterizedSql` only, a native group `combinator`, `not` and `rules`, a native rule `field`, `operator` and `value`; any other key is a form error. Everything the editor stored, in this version and the earlier ones, has these keys only.
- The validation let through three kinds of group that state no condition: a field reference used as a condition (`{"!": {"var": "status"}}`, the field read as true or false whatever operators it was given), a bare value or an empty list under `and`, `or` or `!`, and a native group without rules. A `conditionTree` written as a list was accepted too, where a list is refused at the root. All are now form errors: `and` and `or` hold at least one condition, `!` negates one, a native group holds at least one rule at any depth. The editor has never written any of these.
- The operators of a field with its own `operators` list were checked on the field references that are direct operands of an operation. One written inside a list (`{"==": [[{"var": "status"}], "x"]}`) escaped the check, on an operator its field does not offer. The field is now found at any depth among the operands.

## [1.2.0] - 2026-12-15

### Changed

- `in` and `notIn` on a field that declares `values` use a multiselect of those values instead of a textarea, so a list is picked rather than typed as ids. The editor runs with `listsAsArrays`: the picked values are stored as an array, whatever the processor, and a value holding a comma (a title, for instance) stays whole where a comma-separated string would split it. Fields without `values` keep the textarea and the comma-separated list, and `between` and `notBetween` keep their comma-separated pair. A list saved before as a comma-separated string on a field with `values` reopens in the multiselect and is stored as an array at the next save. An application that reads the stored value has to accept an array for `in` and `notIn` on a field with `values`.
- A stored `in` or `notIn` value the field's `values` no longer lists (a hidden row, a label missing in the admin's locale) is offered as an extra option labelled with the raw value, in the `in` and `notIn` lists only, so the multiselect keeps it and the next save does not drop it.
- `symfony/stimulus-bundle` is allowed in its 3.x line next to 2.31 and later (`^2.31 || ^3.0`). A new Symfony 7.4 application installs it in 3.x, where the bundle could not be required without holding it back to 2.x. The form theme only calls `stimulus_controller` and `stimulus_target`, which 3.x still provides.

## [1.1.1] - 2026-09-24

### Changed

- `thecodingmachine/safe` is required in its 3.x line, `^3.4` instead of `^2.5`. The bundle only calls `Safe\json_decode`, `Safe\json_encode` and catches `Safe\Exceptions\JsonException`, all still provided by Safe 3, so the form type behaves as before. An application that holds Safe to 2.x has to move to 3.x to install this version. Safe 3 requires PHP 8.1, already covered by the bundle's PHP 8.3 requirement.

## [1.1.0] - 2026-09-08

### Added

- A `native` processor, `QueryBuilderProcessor::Native`: the hidden input carries the tree as React Query Builder holds it, groups as `{combinator, not, rules}` and rules as `{field, operator, value}`, without the ids the editor keeps for itself, for an application that compiles the rules into a query on its own. The stored form folds like the other processors ("List of values" stored as `=`, `in` and `notIn` lists comma-separated, rules without a field or an operator and empty groups left out) and nothing is rewritten for evaluation: `regex` holds the pattern as typed, `null` and `notNull` on a `Number` field are stored as picked. An emptied group reaches the model as `null`, like an empty tree under the other processors. Reopening a saved value detects its shape, so a value saved under another processor is migrated at the next save. `ConditionTreeValidator::assertValid()` checks a native tree rule by rule, and `Operator::nativeOperator()` gives the name each operator is stored under.
- `Field.operators`: a field can declare its own ordered list of operators, as `Operator` cases or backing strings, in the DTO and in the array shape alike. The list replaces the `operators` option on that field and is taken as written, without the type compatibility filter, so a `Number` field can offer `in` and `notIn`. An empty list, a repeated or an unknown operator throws an `InvalidOptionsException` when the form is built. The server-side check holds each field to its own list, or to the `operators` option when it has none, so a list declared on one field opens nothing to another. `ConditionTreeValidator` takes the per-field lists as an optional third constructor argument. New `OperatorListNormalizer` service and `OperatorListNormalizationException`.
- The Stimulus controller follows changes of its `fields`, `operators` and `lang` values after render, written as `data-query-builder-*-value` attributes by another controller. The editor is rebuilt with the new settings and the query as it currently is. Rules on a field the new list no longer declares, or whose operator their field no longer offers, are dropped, and a group left empty with them. A `valuesList` rule whose field no longer offers that operator or no longer declares its value becomes the `=` it is stored as, when `=` is offered. The hidden input is then rewritten through the active processor, with the usual `input` and `change` events. Writing an attribute with the value the editor already has does nothing.
- Changing the `processor` value after render rewrites the hidden input in the new format without waiting for an edit, so a form reopened on a value saved under another processor is migrated on submit.
- Webpack Encore can load the controller: the bundle's `assets/` directory is added to the application's `package.json` as a path dependency and `@symfony/stimulus-bridge` picks the controller up, lazy loading included. The controller has no JSX, so the React preset of Encore is not needed. The README documents both setups.

### Changed

- `symfony/asset-mapper` is no longer required. It moved from `require` to `require-dev` and `suggest`, and the bundle registers its `assets/` directory with AssetMapper only when the package is installed. An application that relied on the bundle to pull AssetMapper in has to require `symfony/asset-mapper` itself.
- React Query Builder is pinned to 8.23.1 (`react-querybuilder`, `@react-querybuilder/core`, `@react-querybuilder/bootstrap` and `@react-querybuilder/dnd`, previously 8.14.0) and React to 19.2.8 (previously 19.2.4). The peer dependencies ask for `^8.23.1`. In the `symfony.importmap` block, `redux` 5.0.1 is pinned and the React entries come last: Symfony Flex requires the entries one by one, in file order, and `react-dnd` brings `redux` 4 and `react` 18 with it, so the entries it would overwrite have to come after it.

### Fixed

- Under the `parameterized` processor, an empty editor now writes `{}` to the hidden input, as the other processors do, instead of a `{"conditionTree": {}, "parameterizedSql": "(1 = 1)"}` object. The model transformer already read `null` from both, but the input value differed from the one the page was rendered with, and an `input` event fired for a form the user had not changed.
- Following the `importmap:require` command of the README gave an importmap where `dnd-core`, a dependency of React DnD, brought redux 4 in first while the `@reduxjs/toolkit` used by React Query Builder needs redux 5. The controller failed to load with "The requested module 'redux' does not provide an export named 'isAction'". The command now lists `redux`, which resolves it to the current major.

## [1.0.0] - 2026-09-04

### Added

- `QueryBuilderType`, a form type built on `HiddenType`. Its form theme wraps the hidden input in a `<div>` handled by the bundled `query-builder` Stimulus controller, which mounts [React Query Builder](https://react-querybuilder.js.org/) with its Bootstrap theme and drag-and-drop, and rewrites the input on every change. There is no Node build step and no dedicated endpoint. The theme renders the label, help text and errors of the field like any other row.
- The `fields` option, as `Field` objects or plain arrays: `name`, `type`, `label`, `labelInformation` and `values`. The `ValueType` enum covers `Text`, `Number`, `Date` and `Boolean`. A field with `values` gets a select of its declared values and the "List of values" operator. A missing or empty `name`, a duplicated `name` or an unknown `type` throws an `InvalidOptionsException` when the form is built.
- The `operators` option and the `Operator` enum, 21 operators including the bundle's own `regex`, `notRegex`, `<=ndays`, `>=ndays` and `valuesList`. The list is exhaustive and ordered, and type compatibility still applies.
- The `processor` option: `jsonLogic` (default) stores the [JsonLogic](https://jsonlogic.com/) tree, `parameterized` stores an object holding the tree under `conditionTree` and a parameterized SQL preview under `parameterizedSql`. An empty editor gives `null` under both.
- The `lang` option, defaulting to `kernel.default_locale`, with English and French labels bundled.
- A model transformer decoding the submitted JSON into a plain PHP array, or `null` when the builder is empty. Invalid JSON, a scalar or a list becomes a regular form error, not an exception.
- Server-side validation of the submitted tree against the declared `fields` and `operators`, on by default and switched off with `validate_condition_tree`. `ConditionTreeValidator` can also be used on its own and throws `ConditionTreeValidationException`. A refused tree becomes a form error and never reaches the model.
- Reopening a saved tree in the editor: regex delimiters are stripped and "List of values" rules are restored.
- `JsonLogicOperations`, registering into a PHP JsonLogic evaluator the seven operations the trees use beyond standard JsonLogic: `startsWith`, `endsWith`, `regex`, `notRegex`, `<=ndays`, `>=ndays` and `notNull`.
- Requirements: PHP 8.3 or later, Symfony 7.4, AssetMapper, Stimulus and Twig, and Bootstrap CSS on the pages that render the widget. Continuous integration runs PHPStan, Psalm and PHP-CS-Fixer.

[2.0.0]: https://github.com/openstudio-fr/query-builder-bundle/releases/tag/v2.0.0
[1.2.0]: https://github.com/openstudio-fr/query-builder-bundle/releases/tag/v1.2.0
[1.1.1]: https://github.com/openstudio-fr/query-builder-bundle/releases/tag/v1.1.1
[1.1.0]: https://github.com/openstudio-fr/query-builder-bundle/releases/tag/v1.1.0
[1.0.0]: https://github.com/openstudio-fr/query-builder-bundle/releases/tag/v1.0.0
