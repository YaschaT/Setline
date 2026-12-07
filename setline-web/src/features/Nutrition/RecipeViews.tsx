// RecipeViews.swift — recipes in Add food, under their own tab: the ones for
// the meal being added to, each a row that says what it is worth before it is
// opened — the calories and all three macros, how long it takes, what kind of
// cooking, and whether it fits what is left of the day.
import { useState } from "react";
import { SL, slFont, slNumerals } from "../../design/tokens";
import { HStack, Menu, Pressable, ScrollView, Spacer, Text, VStack } from "../../design/swiftui";
import { SFSymbol } from "../../design/SFSymbol";
import { SLOutlineButton, SLPrimaryButton, colorOpacity, spring } from "../../design/SetlineTokens";
import { Presentation, useReduceMotion } from "../../design/support";
import { slFixed } from "../../design/SLDynamicType";
import { SLSound } from "../../design/SLSound";
import { SLFoodPhoto } from "../../design/components/SLFoodPhoto";
import { SLGlyph } from "../../design/components/SLGlyph";
import { SLHairline, slBody, slHitTarget, slMeta } from "../../design/components/SLText";
import { SLSectionHead } from "../../design/components/SLPieces";
import { SLPress } from "../../design/components/SLPress";
import { NumberDisplay } from "../../core/Engine/NumberDisplay";
import { Meal, MealSection } from "../../core/Nutrition/NutritionDay";
import { Recipe, Recipe_Tag, Recipes, Recipe_Ingredient } from "../../core/Nutrition/Recipes";
import { rounded } from "../../core/Support/swift";

const meals: Meal[] = [Meal.ontbijt, Meal.lunch, Meal.avondeten, Meal.snack];

/**
 * Recipes in Add food, under their own tab: the ones for the meal being added
 * to, each a row that says what it is worth before it is opened.
 */
export function RecipeList({
  meal,
  caloriesLeft,
  display,
  onOpen,
}: {
  meal: Meal;
  caloriesLeft: number | undefined;
  display: NumberDisplay;
  onOpen: (recipe: Recipe) => void;
}) {
  const recipes = Recipes.for(meal);
  return (
    <VStack alignment="leading" spacing={SL.Space.s2} style={{ alignSelf: "stretch", alignItems: "stretch" }}>
      <Text {...slMeta()} color={SL.Ink.tertiary}>
        {`${recipes.length} high-protein ${MealSection.title({ of: meal === Meal.preWorkout ? Meal.snack : meal }).toLowerCase()} recipes · values per serving`}
      </Text>
      {recipes.map((recipe) => (
        <RecipeRow key={recipe.id} recipe={recipe} display={display} fits={Recipe.fits(recipe, { caloriesLeft })} onOpen={() => onOpen(recipe)} />
      ))}
      <Text {...slMeta()} color={SL.Ink.tertiary} style={{ paddingTop: SL.Space.s1 }}>
        Values worked out per ingredient from USDA FoodData Central.
      </Text>
    </VStack>
  );
}

/** One recipe as a row card: photo, name, time and kind; the calories with the three macros as numbers and as one split bar. */
export function RecipeRow({ recipe, display, fits, onOpen }: { recipe: Recipe; display: NumberDisplay; fits: boolean | undefined; onOpen: () => void }) {
  const m = Recipe.macros(recipe);
  const whole = (v: number) => NumberDisplay.whole(display, v);
  const tag = Recipe.tags(recipe).find((t) => t !== Recipe_Tag.quick);
  const figure = (value: string, label: string, lead = false) => (
    <HStack key={label} alignment="firstTextBaseline" spacing={2} style={{ ...slNumerals, flexShrink: 0, whiteSpace: "nowrap" }}>
      <Text size={lead ? SL.TypeSize.lead : SL.TypeSize.body} weight={SL.Weight.semibold} numerals color={SL.Ink.primary}>
        {value}
      </Text>
      <Text size={SL.TypeSize.micro} weight={SL.Weight.medium} color={SL.Ink.secondary}>
        {label}
      </Text>
    </HStack>
  );
  return (
    <SLPress
      scale={0.98}
      onPress={onOpen}
      aria-label={`${recipe.name}, ${recipe.minutes} minutes, ${NumberDisplay.kcal(display, m.calories)}, ${whole(m.protein)} grams of protein, ${whole(m.carbs)} carbs, ${whole(m.fat)} fat${fits === true ? ", fits your day" : ""}. Opens the recipe`}
      style={{ alignSelf: "stretch", textAlign: "left" }}
    >
      <VStack alignment="leading" spacing={SL.Space.s3} style={{ alignItems: "stretch", padding: SL.Space.s4, borderRadius: SL.Radius.lg, background: SL.Surface.raised2 }}>
        <HStack alignment="top" spacing={SL.Space.s3}>
          <RecipePhoto name={recipe.imageName} size={52} />
          <VStack alignment="leading" spacing={3} style={{ flex: "1 1 0", minWidth: 0 }}>
            <Text {...slBody(SL.Weight.semibold)} color={SL.Ink.primary}>
              {recipe.name}
            </Text>
            <HStack spacing={6} style={{ ...slFont(SL.TypeSize.micro, SL.Weight.medium), color: SL.Ink.secondary, whiteSpace: "nowrap", overflow: "hidden" }}>
              <HStack spacing={3}>
                <SLGlyph name="clock" size={11} fixed />
                <span>{`${recipe.minutes} min`}</span>
              </HStack>
              {tag !== undefined && (
                <>
                  <span>·</span>
                  <span>{tag}</span>
                </>
              )}
            </HStack>
          </VStack>
          <SLGlyph name="chevronRight" size={13} color={SL.Ink.tertiary} style={{ marginTop: 4, flexShrink: 0 }} />
        </HStack>
        <HStack alignment="firstTextBaseline" spacing={SL.Space.s4}>
          {figure(whole(m.calories), "kcal", true)}
          {figure(whole(m.protein), "P")}
          {figure(whole(m.carbs), "C")}
          {figure(whole(m.fat), "F")}
          <Spacer minLength={0} />
          {fits === true && (
            <span
              style={{
                ...slFont(SL.TypeSize.micro, SL.Weight.semibold),
                color: SL.Signal.action,
                paddingLeft: SL.Space.s2,
                paddingRight: SL.Space.s2,
                paddingTop: 4,
                paddingBottom: 4,
                borderRadius: SL.Radius.pill,
                background: SL.Signal.actionTint,
                whiteSpace: "nowrap",
                flexShrink: 0,
                lineHeight: 1.25,
              }}
            >
              Fits your day
            </span>
          )}
        </HStack>
        <MacroSplitBar recipe={recipe} height={5} />
      </VStack>
    </SLPress>
  );
}

/** Where the energy comes from: protein, carbs and fat as one bar, protein in lime and the other two in quieter shades of it. */
export function MacroSplitBar({ recipe, height = 6 }: { recipe: Recipe; height?: number }) {
  const split = Recipe.energySplit(recipe);
  const part = (share: number, fill: string) => (
    <div style={{ flex: `${share} 1 0`, minWidth: 0, height, borderRadius: height / 2, background: fill }} />
  );
  return (
    <div aria-hidden style={{ display: "flex", gap: 2, alignSelf: "stretch", height }}>
      {split.protein > 0 && part(split.protein, SL.Signal.action)}
      {split.carbs > 0 && part(split.carbs, colorOpacity(SL.Signal.action, 0.45))}
      {split.fat > 0 && part(split.fat, colorOpacity(SL.Signal.action, 0.2))}
    </div>
  );
}

/** The main ingredient's photo, graded down to sit on the dark ground. */
export function RecipePhoto({ name, size }: { name: string; size: number }) {
  return (
    <div aria-hidden style={{ position: "relative", width: size, height: size, flexShrink: 0, borderRadius: "50%", overflow: "hidden" }}>
      <SLFoodPhoto source={{ kind: "asset", value: name }} cornerRadius={size / 2} style={{ width: size, height: size, filter: "saturate(0.7)" }} />
      <div style={{ position: "absolute", inset: 0, borderRadius: "50%", background: colorOpacity(SL.Surface.ground, 0.32) }} />
      <div style={{ position: "absolute", inset: 0, borderRadius: "50%", boxShadow: `inset 0 0 0 1.5px ${SL.Surface.hairlineStrong}` }} />
    </div>
  );
}

/**
 * A recipe, opened: what it gives at the servings chosen and how much of what
 * is left of the day that is; what goes in, each with its own calories —
 * ticked off while you shop or cook — how to make it, and the two things to
 * do with it: log it, or keep it as a meal of your own.
 */
export function RecipeSheet({
  recipe,
  display,
  meal: initialMeal,
  servings: initialServings,
  caloriesLeft,
  onLog,
  onSave,
  onClose,
}: {
  recipe: Recipe;
  display: NumberDisplay;
  meal?: Meal;
  /** Where the stepper starts: a meal idea opens at the servings it was offered at. */
  servings?: number;
  caloriesLeft?: number;
  onLog: (meal: Meal, servings: number) => void;
  /** Copies it into My meals, where it can be changed. */
  onSave?: () => void;
  onClose: () => void;
}) {
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const [meal, setMeal] = useState<Meal>(() => {
    const start = initialMeal ?? recipe.meal;
    return start === Meal.preWorkout ? Meal.snack : start;
  });
  const [servings, setServings] = useState(initialServings ?? 1);
  const [saved, setSaved] = useState(false);
  const reduceMotion = useReduceMotion();
  const m = Recipe.macros(recipe, { servings });
  const whole = (v: number) => NumberDisplay.whole(display, v);

  const stat = (value: string, label: string) => (
    <VStack key={label} alignment="leading" spacing={2} style={{ flex: "1 1 0", minWidth: 0 }}>
      <Text size={SL.TypeSize.title} weight={SL.Weight.semibold} numerals color={SL.Ink.primary}>
        {value}
      </Text>
      <Text {...slMeta()} color={SL.Ink.secondary} lineLimit={1} minimumScaleFactor={0.8} style={{ maxWidth: "100%" }}>
        {label}
      </Text>
    </VStack>
  );

  const stepButton = (symbol: "minus" | "plus", enabled: boolean, action: () => void) => (
    <Pressable
      onPress={action}
      disabled={!enabled}
      aria-label={symbol === "minus" ? "Fewer servings" : "More servings"}
      style={{ width: SL.Space.hitMin, height: 40, display: "grid", placeItems: "center", background: "transparent" }}
    >
      <SFSymbol name={symbol} size={14} weight={600} color={enabled ? SL.Ink.primary : SL.Ink.tertiary} />
    </Pressable>
  );

  /** Servings, what they give, where it comes from, and what share of the day's calories left that is. */
  const nutritionCard = (() => {
    const split = Recipe.energySplit(recipe);
    const share = caloriesLeft === undefined ? 0 : caloriesLeft > 0 ? m.calories / caloriesLeft : 2;
    return (
      <VStack
        alignment="leading"
        spacing={SL.Space.s4}
        style={{
          alignSelf: "stretch",
          alignItems: "stretch",
          padding: SL.Space.s4,
          background: SL.Surface.raised,
          borderRadius: SL.Radius.xl,
          boxShadow: `inset 0 0 0 ${SL.Metric.border}px ${SL.Surface.hairline}`,
        }}
      >
        <HStack>
          <Text {...slBody(SL.Weight.semibold)} color={SL.Ink.primary}>
            Servings
          </Text>
          <Spacer />
          <HStack
            spacing={0}
            role="group"
            aria-label={`Servings, ${Recipe.servingsLabel(servings)}`}
            style={{ borderRadius: SL.Radius.pill, background: SL.Surface.raised2 }}
          >
            {stepButton("minus", servings > 0.5, () => setServings((s) => Math.max(0.5, s - 0.5)))}
            <Text size={SL.TypeSize.lead} weight={SL.Weight.semibold} numerals color={SL.Ink.primary} style={{ minWidth: 40, textAlign: "center" }}>
              {Recipe.servingsLabel(servings)}
            </Text>
            {stepButton("plus", servings < 6, () => setServings((s) => Math.min(6, s + 0.5)))}
          </HStack>
        </HStack>

        <HStack alignment="top" spacing={0}>
          {stat(whole(m.calories), "kcal")}
          {stat(whole(m.protein), "g protein")}
          {stat(whole(m.carbs), "g carbs")}
          {stat(whole(m.fat), "g fat")}
        </HStack>

        <VStack alignment="leading" spacing={SL.Space.s2} style={{ alignItems: "stretch" }}>
          <MacroSplitBar recipe={recipe} height={8} />
          <Text {...slMeta()} numerals color={SL.Ink.secondary}>
            {`${rounded(split.protein * 100)} % protein · ${rounded(split.carbs * 100)} % carbs · ${rounded(split.fat * 100)} % fat`}
          </Text>
        </VStack>

        {caloriesLeft !== undefined && (
          <HStack spacing={SL.Space.s2} alignment="top">
            <SFSymbol
              name={share <= 1.1 ? "checkmark.circle.fill" : "exclamationmark.circle.fill"}
              size={15}
              weight={600}
              color={share <= 1.1 ? SL.Signal.action : SL.Signal.attention}
              style={{ marginTop: 1, flexShrink: 0 }}
            />
            <Text {...slMeta(SL.Weight.medium)} numerals color={SL.Ink.primary}>
              {caloriesLeft <= 0
                ? "Your calories for the day are used up."
                : share <= 1.1
                  ? `${rounded(share * 100)} % of the ${whole(caloriesLeft)} kcal you have left`
                  : `${whole(m.calories - caloriesLeft)} kcal more than you have left`}
            </Text>
          </HStack>
        )}
      </VStack>
    );
  })();

  const ingredientRow = (item: Recipe_Ingredient, index: number) => {
    const on = ticked.has(index);
    const kcal = Recipe_Ingredient.macros(item, { servings }).calories;
    const amount = Recipe_Ingredient.amount(item, { servings });
    return (
      <Pressable
        onPress={() => {
          const next = new Set(ticked);
          if (on) next.delete(index);
          else next.add(index);
          setTicked(next);
        }}
        aria-label={`${item.name}, ${amount}, ${NumberDisplay.kcal(display, kcal)}`}
        aria-pressed={on}
        style={{ display: "flex", alignItems: "center", gap: SL.Space.s3, minHeight: 54, width: "100%", textAlign: "left", background: "transparent" }}
      >
        <div
          style={{
            width: 24,
            height: 24,
            flexShrink: 0,
            borderRadius: "50%",
            display: "grid",
            placeItems: "center",
            background: on ? SL.Signal.action : "transparent",
            boxShadow: on ? "none" : `inset 0 0 0 1.5px ${SL.Surface.mute}`,
            transition: reduceMotion ? "none" : `background-color ${spring(0.25, 0.7)}`,
          }}
        >
          {on && <SLGlyph name="check" size={12} fixed color={SL.Signal.onAction} />}
        </div>
        <VStack alignment="leading" spacing={1} style={{ flex: "1 1 0", minWidth: 0 }}>
          <Text {...slBody()} color={on ? SL.Ink.secondary : SL.Ink.primary} style={{ textDecoration: on ? "line-through" : "none", textDecorationColor: SL.Ink.tertiary }}>
            {item.name}
          </Text>
          <Text {...slMeta()} numerals color={SL.Ink.secondary}>
            {amount}
          </Text>
        </VStack>
        <Text {...slMeta()} numerals color={SL.Ink.tertiary} style={{ flexShrink: 0 }}>
          {`${whole(kcal)} kcal`}
        </Text>
      </Pressable>
    );
  };

  const tags = Recipe.tags(recipe);

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: "1 1 0", minHeight: 0, height: "100%", background: SL.Surface.ground }}>
      <Presentation dragIndicator="visible" background={SL.Surface.ground} />
      <ScrollView style={{ flex: "1 1 0" }}>
        <VStack
          alignment="leading"
          spacing={SL.Space.s6}
          style={{ paddingLeft: SL.Space.gutterSession, paddingRight: SL.Space.gutterSession, paddingBottom: SL.Space.s6, paddingTop: 14 }}
        >
          <HStack style={{ alignSelf: "stretch" }}>
            <Spacer />
            <Pressable onPress={onClose} style={{ background: "transparent" }}>
              <span style={{ ...slFont(SL.TypeSize.body, SL.Weight.medium), color: SL.Ink.secondary, display: "inline-block", ...slHitTarget() }}>Done</span>
            </Pressable>
          </HStack>

          {/* The head: the photo, which meal, the name, the time. */}
          <VStack alignment="leading" spacing={SL.Space.s3} style={{ alignSelf: "stretch" }}>
            <HStack alignment="center" spacing={SL.Space.s4}>
              <RecipePhoto name={recipe.imageName} size={72} />
              <VStack alignment="leading" spacing={4} style={{ flex: "0 1 auto" }}>
                <Text size={SL.TypeSize.micro} weight={SL.Weight.bold} tracking={1} color={SL.Ink.secondary}>
                  {recipe.meal === Meal.snack ? "SNACK" : Meal.label(recipe.meal).toUpperCase()}
                </Text>
                <Text as="h2" size={SL.TypeSize.title} weight={SL.Weight.bold} color={SL.Ink.primary}>
                  {recipe.name}
                </Text>
                <Text {...slMeta()} color={SL.Ink.secondary}>
                  {`${recipe.minutes} min · ${recipe.ingredients.length} ingredients · ${recipe.steps.length} steps`}
                </Text>
              </VStack>
            </HStack>
            <Text {...slBody()} color={SL.Ink.secondary}>
              {recipe.summary}
            </Text>
            {tags.length > 0 && (
              <HStack spacing={SL.Space.s1} style={{ flexWrap: "wrap", rowGap: SL.Space.s1 }}>
                {tags.map((tag) => (
                  <span
                    key={tag}
                    style={{
                      ...slFont(SL.TypeSize.micro, SL.Weight.semibold),
                      color: SL.Ink.secondary,
                      paddingLeft: SL.Space.s2,
                      paddingRight: SL.Space.s2,
                      paddingTop: 4,
                      paddingBottom: 4,
                      borderRadius: SL.Radius.pill,
                      background: SL.Surface.raised2,
                      whiteSpace: "nowrap",
                      lineHeight: 1.25,
                    }}
                  >
                    {tag}
                  </span>
                ))}
              </HStack>
            )}
          </VStack>

          {nutritionCard}

          <VStack alignment="leading" spacing={SL.Space.s2} style={{ alignSelf: "stretch" }}>
            <SLSectionHead title="Ingredients" meta={ticked.size === 0 ? "tap to tick off" : `${ticked.size} of ${recipe.ingredients.length}`} />
            <VStack
              spacing={0}
              style={{
                alignSelf: "stretch",
                alignItems: "stretch",
                paddingLeft: SL.Space.s4,
                paddingRight: SL.Space.s4,
                background: SL.Surface.raised,
                borderRadius: SL.Radius.xl,
                boxShadow: `inset 0 0 0 ${SL.Metric.border}px ${SL.Surface.hairline}`,
              }}
            >
              {recipe.ingredients.map((item, index) => (
                <div key={index} style={{ position: "relative" }}>
                  {ingredientRow(item, index)}
                  {index > 0 && <SLHairline style={{ position: "absolute", top: 0, left: 0, right: 0 }} />}
                </div>
              ))}
            </VStack>
          </VStack>

          <VStack alignment="leading" spacing={SL.Space.s3} style={{ alignSelf: "stretch" }}>
            <SLSectionHead title="Method" meta={`${recipe.steps.length} steps`} />
            {recipe.steps.map((step, index) => (
              <HStack key={index} alignment="top" spacing={SL.Space.s3} aria-label={`Step ${index + 1}. ${step}`} style={{ paddingLeft: SL.Space.s1, paddingRight: SL.Space.s1 }}>
                <div
                  style={{
                    ...slFixed(13, SL.Weight.bold),
                    color: SL.Ink.primary,
                    width: 26,
                    height: 26,
                    flexShrink: 0,
                    display: "grid",
                    placeItems: "center",
                    borderRadius: "50%",
                    background: SL.Surface.raised2,
                    boxShadow: `inset 0 0 0 1px ${SL.Surface.hairlineStrong}`,
                  }}
                >
                  {`${index + 1}`}
                </div>
                <Text {...slBody()} color={SL.Ink.primary} lineHeight={(SL.TypeSize.body * 1.25 + 3) / SL.TypeSize.body} style={{ flex: "1 1 0", paddingTop: 2 }}>
                  {step}
                </Text>
              </HStack>
            ))}
          </VStack>

          {onSave && (
            <SLOutlineButton
              disabled={saved}
              onPress={() => {
                onSave();
                setSaved(true);
                SLSound.play("pop");
              }}
              style={{ alignSelf: "stretch" }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: SL.Space.s2 }}>
                <SFSymbol name={saved ? "checkmark" : "square.and.pencil"} size={15} weight={600} />
                {saved ? "Saved to My meals" : "Save to My meals to change it"}
              </span>
            </SLOutlineButton>
          )}

          <Text {...slMeta()} color={SL.Ink.tertiary}>
            Values worked out per ingredient from USDA FoodData Central.
          </Text>
        </VStack>
      </ScrollView>

      <VStack
        spacing={SL.Space.s2}
        style={{
          flexShrink: 0,
          alignItems: "center",
          paddingLeft: SL.Space.gutterSession,
          paddingRight: SL.Space.gutterSession,
          paddingTop: SL.Space.s2,
          paddingBottom: `calc(${SL.Space.s3}px + env(safe-area-inset-bottom))`,
          background: SL.Surface.ground,
        }}
      >
        <Menu
          entries={meals.map((item) => ({
            kind: "button" as const,
            title: item === Meal.snack ? "Snacks" : Meal.label(item),
            action: () => setMeal(item),
          }))}
          label={
            <HStack spacing={4} style={{ ...slFont(SL.TypeSize.meta, SL.Weight.medium), color: SL.Ink.secondary, minHeight: 32 }}>
              <span>{`Log to ${meal === Meal.snack ? "snacks" : Meal.spoken(meal)}`}</span>
              <SLGlyph name="chevronDown" size={12} />
            </HStack>
          }
        />
        <div style={{ alignSelf: "stretch", display: "flex", flexDirection: "column" }}>
          <SLPrimaryButton onPress={() => onLog(meal, servings)}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 10, ...slNumerals }}>
              <SLGlyph name="plus" size={16} />
              {servings === 1
                ? `Log this · ${whole(m.calories)} kcal`
                : `Log ${Recipe.servingsLabel(servings)} servings · ${whole(m.calories)} kcal`}
            </span>
          </SLPrimaryButton>
        </div>
      </VStack>
    </div>
  );
}

