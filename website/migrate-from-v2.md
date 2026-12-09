# Migrate from v2

v3 changes how a reference is in a JSON AST. This page lists each change that
can break code, and what to do about it. TypeScript reports most of them.

## A reference isn't an object

In v2, a reference was an object node whose `type` was `"reference"`, with
an `href`. In v3, its `type` is `"jref-reference"`, and it has no `jsonType`,
because a reference isn't JSON. Its one child is the object it's written as,
such as `{ "$ref": "/a" }`. Replace `"reference"` with `"jref-reference"` in
tests such as `jrefFindAll(session, target, "jref-reference", manual)`, in
selectors such as `[type=jref-reference]`, and in unist utilities such as
`visit(tree, "jref-reference", visitor)`. For more information, see
[Parse JSON and JRef](parsing.md#parse).

To the `jref` functions, a reference is a value without members, even with
`reference: "manual"`. A walk doesn't go into it, so a selector such as
`:scope[type=reference] > [key=$ref]` doesn't find its `$ref`. Use
`jrefHref` to get the URL that a reference refers to. With
`reference: "manual"`, `jrefJsonType` and `jrefValue` throw an `ERR_NOT_JSON`
error for a reference, where v2 gave `"object"` and an `ERR_STRUCTURED_VALUE`
error. Use `jrefIsReference` to check for one first. For more information, see
[Follow references yourself](references.md#read-the-tree-as-its-written).

`toJson` and `jsonValue` write a reference as the object it's written as, as
they did in v2.

## A reference with another property is still a reference

In v2, a reference with a property other than `$ref` was an invalid reference.
In v3, it's a reference, and the property is in the object it's written as.
It's still an `unknown-reference-property` error, so the parse fails.

## An invalid reference isn't an object

An object with a `$ref` that isn't a valid reference is a node whose `type` is
`"jref-invalid-reference"`, where v2's was `"invalid-reference"`. Like a
reference, it has no `jsonType`, and its one child is the object it's written
as. To read the object's properties, read its child.

## Types

`JrefReferenceNode<A, C>` is the type of a reference in any media type's tree,
with its annotations `A` and the type of its child `C`. `JrefReference` is a
JRef reference. `JrefInvalidReferenceNode` isn't a `JsonObjectNode` any more,
and `AnyJsonNode` includes `JrefReferenceNode`.
