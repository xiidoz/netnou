// Memory that is given back as soon as it is of no more use.

/**
 * Gives the memory of large lists of numbers back at once: they are empty from
 * then on, and so is every other view of the same memory. A list that is only
 * dropped stays until the garbage collector comes by, which hundreds of
 * megabytes outside of its own heap do not hurry, and an import reads an
 * extract several times, each time into as much memory again.
 * @param lists typed arrays, or null for one that is not there
 */
export function giveBack(...lists) {
  for (const list of lists) if (list && !list.buffer.detached) list.buffer.transfer(0);
}
