// Debounced, cancellable search orchestration for the launcher.
//
// Typing in the shared suite search box used to debounce the network request
// but still let an in-flight result from an older query land and re-render the
// grid, which made rapid typing feel janky. This controller keeps a single
// generation counter: each new keystroke cancels the pending timer, aborts the
// previous in-flight task's AbortController and settles its waiter as
// "cancelled", so stale work can never repaint the result list.

export function createSearchController({ debounceMs = 200 } = {}) {
    let timer = null;
    let generation = 0;
    let controller = null;
    let waiter = null;

    function settle(value, isError = false) {
        const w = waiter;
        waiter = null;
        if (!w) return;
        if (isError) w.reject(value);
        else w.resolve(value);
    }

    function abortInFlight() {
        if (controller) {
            try { controller.abort(); } catch { /* abort is best-effort */ }
            controller = null;
        }
    }

    function cancel() {
        if (timer !== null) {
            clearTimeout(timer);
            timer = null;
        }
        abortInFlight();
        generation += 1;
        settle({ cancelled: true, generation });
    }

    /**
     * Debounce `task`, cancelling any prior scheduled or in-flight search.
     * `task` receives `{ signal, generation }`; the signal aborts when a newer
     * search supersedes it. A stale result is dropped and the promise settles
     * with `{ cancelled: true }`.
     */
    function run(task, delay = debounceMs) {
        if (timer !== null) {
            clearTimeout(timer);
            timer = null;
        }
        abortInFlight();
        settle({ cancelled: true, generation }); // supersede the previous waiter
        generation += 1;
        const gen = generation;
        const AC = (typeof AbortController !== 'undefined')
            ? AbortController
            : class { constructor() { this.signal = { aborted: false }; } abort() { this.signal.aborted = true; } };
        const myController = new AC();
        controller = myController;
        const signal = myController.signal;

        return new Promise((resolve, reject) => {
            waiter = { resolve, reject };
            timer = setTimeout(() => {
                timer = null;
                if (gen !== generation) return;
                let result;
                try {
                    result = task({ signal, generation: gen });
                } catch (error) {
                    if (controller === myController) controller = null;
                    settle(error, true);
                    return;
                }
                Promise.resolve(result).then(
                    (value) => {
                        if (gen !== generation) return;
                        if (controller === myController) controller = null;
                        settle(value);
                    },
                    (error) => {
                        if (gen !== generation) return;
                        if (controller === myController) controller = null;
                        settle(error, true);
                    },
                );
            }, Math.max(0, Number(delay) || 0));
        });
    }

    return {
        run,
        cancel,
        get generation() { return generation; },
        get pending() { return timer !== null; },
        get inFlight() { return controller !== null; },
    };
}

let shared = null;
export function getSearchController() {
    if (!shared) shared = createSearchController();
    return shared;
}
