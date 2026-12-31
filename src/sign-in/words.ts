import { randomInt } from 'node:crypto';

/** Short, common and hard to mix up, also for somebody whose first language isn't English. */
const WORDS = `
acorn actor alarm album amber angel ankle apple april apron arrow atlas autumn award bacon badge
bakery balcony ball bamboo banana band barrel basket beach beard bell bench berry bicycle bird blanket
boat bone book boot bottle bowl box branch bread brick bridge broom brush bubble bucket bus
butter button cabin cable cactus cake camel camera candle canoe carpet carrot castle cat ceiling chain
chair chalk cheese cherry circle circus city clay clock cloud clown coat coffee coin comet compass
cookie copper coral corn cotton cousin cow crab crown cup curtain dance deer desert desk diamond
doctor dog dolphin donkey door dragon drawer dream dress drum duck eagle ear earth egg elbow
elephant engine evening eye face factory farm feather fence finger fire fish flag flower flute forest
fork fountain fox frog garden garlic gate ghost giant giraffe glass glove goat gold grape grass
guitar hammer harbor hat hill honey horse hotel house ice iron island jacket jungle kettle key
king kitchen kite knee knife ladder lake lamp lemon letter lion lizard magnet map marble market
mirror monkey moon mountain mouse museum mushroom needle nest ocean olive onion orange owl paint palace
panda paper parrot pencil pepper piano pillow pilot pirate planet pocket potato pumpkin queen rabbit radio
rain ribbon ring river robot rocket roof rope salt school shark sheep shoe silver snake snow
soap spider spoon star stone summer sun table tiger tomato tower train tree tulip turtle umbrella
valley violin wagon wall watch whale wheel window winter wolf wood yellow zebra zoo paddle velvet
`.trim().split(/\s+/);

/** For a person, who has two screens in front of them. They keep nothing secret from a program that began a sign-in. */
export const twoWords = (): string => [0, 0].map(() => WORDS[randomInt(WORDS.length)]).join(' ');

/** However a person writes them. */
export const isSameWords = (typed: string, words: string): boolean => typed.trim().toLowerCase().split(/[\s-]+/).join(' ') === words;
