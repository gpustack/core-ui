import { useMemoizedFn } from 'ahooks';
import { Spin } from 'antd';
import classNames from 'classnames';
import _ from 'lodash';
import qs from 'query-string';
import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState
} from 'react';
import { ChunkRequestError } from '../../../lib/hooks/chunk-request-error';
import useSetChunkFetch from '../../../lib/hooks/use-chunk-fetch';
import useCoreUIContext from '../../../lib/hooks/useCoreUIContext';
import { ansiToSpans, type AnsiStyle } from './ansi';
import { MaxBufferedPages, MeasureInterval, TotalLinesHeader } from './config';
import LogsList, { type LogRow } from './logs-list';
import LogsPagination from './logs-pagination';
import type { ViewerMode } from './logs-paging';
import {
  TailBuffer,
  clampPage,
  navigationFor,
  pageCount,
  pageRange,
  sessionMode
} from './logs-paging';
import './styles/index.less';
import useLogsPagination from './use-logs-pagination';

type ScrollPos = 'top' | 'bottom';
type RequestPhase = 'initial' | 'stream' | 'page';

interface LogsViewerProps {
  height?: number;
  content?: string;
  url: string;
  watchable?: boolean;
  params?: Record<string, any>;
  ref?: any;
  tail?: number;
  enableScorllLoad?: boolean;
  diffHeight?: number;
  isDownloading?: boolean;
  /** Keep the current view on reloads of the same target. */
  resetKey?: string | number;
  /** Reopen the request even when its URL and parameters have not changed. */
  reloadKey?: string | number;
  /** Reports initial reads, streams and user page requests. Page failures
   * leave the displayed rows in place when this callback handles the error. */
  onRequestError?: (
    error: ChunkRequestError,
    context?: { phase: RequestPhase }
  ) => void;
  /** Called after a user-initiated page load, excluding a return to follow. */
  onPageLoaded?: () => void;
  /** Called before opening a follow stream from the pagination controls. */
  onFollowResume?: () => void;
  /** Called once when the current request produces visible log content. */
  onStreamData?: () => void;
  /** Called after a successful non-follow read confirms the whole log is empty. */
  onEmptySnapshot?: () => void;
  onStreamEnd?: () => void;
}

const LogsViewer: React.FC<LogsViewerProps> = forwardRef((props, ref) => {
  const {
    diffHeight,
    url,
    tail: defaultTail,
    enableScorllLoad = true,
    isDownloading,
    watchable,
    resetKey,
    reloadKey,
    params
  } = props;
  const { config } = useCoreUIContext();
  const { pageSize, page, setPage, setTotalPage, totalPage } =
    useLogsPagination();
  const { setChunkFetch } = useSetChunkFetch();
  const chunkRequedtRef = useRef<any>(null);
  // full accumulated log lines; kept in a ref (not state) so streaming append
  // is O(new lines) instead of copying the whole array into state each chunk.
  // Only `legacy` fills this — the other modes never hold the whole log.
  const logsRef = useRef<LogRow[]>([]);
  const tailBufferRef = useRef(
    new TailBuffer<LogRow>(MaxBufferedPages, pageSize)
  );
  const pageLinesRef = useRef<LogRow[]>([]);
  const logParseWorker = useRef<any>(null);
  const tail = useRef<any>(defaultTail);
  const [loading, setLoading] = useState(false);
  const [isAtTop, setIsAtTop] = useState(false);
  const [scrollPos, setScrollPos] = useState<any[]>([]);
  const logListRef = useRef<any>(null);
  const loadMoreDone = useRef(false);
  const pageRef = useRef<any>(page);
  const totalPageRef = useRef<any>(totalPage);
  const isLoadingMoreRef = useRef(false);
  const [currentData, setCurrentPageData] = useState<LogRow[]>([]);
  const [completion, setCompletion] = useState<{
    generation: number;
    emptySnapshot?: boolean;
  } | null>(null);
  const scrollPosRef = useRef<any>({
    pos: 'bottom',
    page: 1
  });
  const lineCountRef = useRef(0);
  const lineIdRef = useRef(0);
  const ansiStyleRef = useRef<AnsiStyle>({});
  const clearScreen = useRef(false);
  const modeRef = useRef<ViewerMode>('legacy');
  const rangeFetchRef = useRef<AbortController | null>(null);
  const measuredAtRef = useRef(0);
  const measureTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Bumped by every navigation, so a read that lands after another one has
  // taken over the view can tell it has been abandoned.
  const generationRef = useRef(0);
  const liveFollowRef = useRef(0);
  const dataGenerationRef = useRef(0);
  const pageGenerationRef = useRef(0);
  // Repeated blocked jumps need distinct resets even without a new request.
  const [pageResetKey, resetPageInput] = useReducer(
    (key: number) => key + 1,
    0
  );
  const pendingPageRef = useRef<{
    target: number;
    pos: ScrollPos;
    totalLines?: number | null;
  } | null>(null);
  const targetRef = useRef(resetKey);
  const retainingRef = useRef(false);
  const [navigationDisabled, setNavigationDisabled] = useState(false);
  const retainView = (retain: boolean) => {
    retainingRef.current = retain;
    setNavigationDisabled(retain);
  };

  // A previous run cannot grow, and a caller that turned following off does
  // not want a live stream either; both open straight into paged reads.
  const canFollow = params?.follow !== false;

  const finishLoadMore = () => {
    isLoadingMoreRef.current = false;
    clearScreen.current = false;
    if (logListRef.current?.scroller) {
      logListRef.current.scroller.style['pointer-events'] = 'auto';
    }
  };

  const cancelSession = () => {
    generationRef.current++;
    chunkRequedtRef.current?.current?.abort?.();
    rangeFetchRef.current?.abort();
    debounceLoading.cancel();
    finishLoadMore();
    if (measureTimerRef.current) {
      clearTimeout(measureTimerRef.current);
      measureTimerRef.current = null;
    }
  };

  useImperativeHandle(ref, () => ({
    abort() {
      cancelSession();
      // Freeze navigation and legacy scroll loading until startSession runs.
      retainView(true);
      pendingPageRef.current = null;
      resetPageInput();
      setLoading(false);
    }
  }));

  // During a reload the refs describe the incoming request. Publish its page
  // numbers together with the first rendered rows, never over the old text.
  const syncPagination = () => {
    if (retainingRef.current) return;
    setPage(pageRef.current);
    setTotalPage(totalPageRef.current);
  };

  const reportError = useMemoizedFn(
    (error: ChunkRequestError, phase: RequestPhase) => {
      setLoading(false);
      if (phase === 'page') resetPageInput();
      props.onRequestError?.(error, { phase });
    }
  );
  const commitPage = useMemoizedFn((generation: number) => {
    if (
      pageGenerationRef.current !== generation ||
      generationRef.current !== generation
    ) {
      return;
    }
    pageGenerationRef.current = 0;
    props.onPageLoaded?.();
  });
  const finishStream = useMemoizedFn((generation: number) => {
    if (generation !== generationRef.current) return;
    if (pageGenerationRef.current === generation) {
      // No visible batch committed this jump. Stay on the displayed page.
      pageGenerationRef.current = 0;
      resetPageInput();
      if (modeRef.current === 'follow') modeRef.current = 'paged';
      if (modeRef.current === 'legacy') {
        loadMoreDone.current = false;
        finishLoadMore();
        setLoading(false);
      }
    }
    if (canFollow) props.onStreamEnd?.();
  });
  const reportData = useMemoizedFn(() => props.onStreamData?.());

  const commitEmptySnapshot = (generation: number) => {
    pendingPageRef.current = null;
    pageGenerationRef.current = 0;
    logsRef.current = [];
    pageLinesRef.current = [];
    finishLoadMore();
    retainView(false);
    pageRef.current = totalPageRef.current = 1;
    syncPagination();
    setCurrentPageData([]);
    setLoading(false);
    setCompletion({ generation, emptySnapshot: true });
  };

  const removeBracketsFromLine = (row: string) => {
    return row.startsWith('(…)') ? row.slice(3) : row;
  };

  const parseLines = (lines: string[]): LogRow[] => {
    return lines.map((content) => ({
      content,
      spans: ansiToSpans(content, ansiStyleRef.current),
      uid: ++lineIdRef.current
    }));
  };

  const debounceLoading = useMemo(
    () =>
      _.debounce(() => {
        setLoading(false);
        finishLoadMore();
      }, 1000),
    []
  );

  const getCurrent = useCallback(() => {
    if (pageRef.current < 1) {
      pageRef.current = 1;
    }
    const start = (pageRef.current - 1) * pageSize;
    const end = pageRef.current * pageSize;
    const currentLogs = logsRef.current.slice(start, end);
    setPage(pageRef.current);
    setCurrentPageData(currentLogs);
  }, [pageSize]);

  /**
   * Read one line range straight from the log route.
   *
   * Only a range-aware route reports the stream's length, and the absence of
   * that header is how the viewer decides to fall back to streaming. A route
   * predating ranges ignores `offset`/`limit` and reads `tail=0` as the whole
   * log, so its body is dropped as soon as the headers show it for what it is.
   * `tail=0` only keeps a caller's `tail` out of a range read.
   */
  const fetchRange = async (range: {
    offset: number;
    limit: number;
  }): Promise<{ text: string; totalLines: number | null } | null> => {
    rangeFetchRef.current?.abort?.();
    const controller = new AbortController();
    rangeFetchRef.current = controller;

    const query = qs.stringify({
      ..._.omit(params || {}, ['watch', 'follow']),
      follow: false,
      tail: 0,
      ...range
    });
    try {
      const response = await fetch(`${config.apiBaseUrl}${url}?${query}`, {
        method: 'GET',
        body: null,
        headers: {
          'Content-Type': 'application/octet-stream'
        },
        signal: controller.signal
      });
      if (controller.signal.aborted) return null;
      if (!response.ok) {
        throw await ChunkRequestError.fromResponse(response);
      }
      const total = response.headers.get(TotalLinesHeader)?.trim();
      if (!total || !/^\d+$/.test(total)) {
        controller.abort();
        return { text: '', totalLines: null };
      }
      const text = await response.text();
      return controller.signal.aborted
        ? null
        : { text, totalLines: Number(total) };
    } catch (error) {
      // AbortError may also originate from an interrupted response body.
      if (controller.signal.aborted) return null;
      throw error;
    }
  };

  const updateContent = (data: string) => {
    if (isLoadingMoreRef.current) {
      setLoading(true);
      if (logListRef.current?.scroller) {
        logListRef.current.scroller.style['pointer-events'] = 'none';
      }
    }
    logParseWorker.current.postMessage({
      generation: generationRef.current,
      inputStr: data,
      page: pageRef.current,
      reset: clearScreen.current,
      isDownloading: isDownloading
    });
    clearScreen.current = false;
  };

  const createChunkConnection = (phase: 'stream' | 'page' = 'stream') => {
    const generation = ++generationRef.current;
    if (modeRef.current === 'follow') liveFollowRef.current = generation;
    let hasInput = false;
    if (phase === 'page') pageGenerationRef.current = generation;
    chunkRequedtRef.current?.current?.abort?.();
    logParseWorker.current?.postMessage({
      generation,
      inputStr: '',
      page: pageRef.current,
      reset: true,
      isDownloading: isDownloading
    });
    chunkRequedtRef.current = setChunkFetch({
      url,
      params: {
        tail: tail.current,
        ...props.params
      },
      ...(watchable ? { watch: params?.watch ?? true } : {}),
      contentType: 'text',
      handler: (data) => {
        if (generation !== generationRef.current || !data) return;
        hasInput = true;
        updateContent(data);
      },
      onRequestError:
        modeRef.current === 'follow' ||
        props.onRequestError ||
        props.onStreamData ||
        props.onPageLoaded
          ? (error) => {
              if (generation !== generationRef.current) return;
              liveFollowRef.current = 0;
              if (!props.onRequestError) {
                // An inline error is not log data or evidence of a live stream.
                dataGenerationRef.current = generation;
                pageGenerationRef.current = 0;
                updateContent(`${error.message}\n`);
                return;
              }
              // Do not let queued worker results or measurements outlive a
              // failed connection and overwrite the retained page.
              const loadingPage = pageGenerationRef.current === generation;
              cancelSession();
              if (loadingPage) loadMoreDone.current = false;
              reportError(error, loadingPage ? 'page' : 'stream');
            }
          : undefined,
      onStreamEnd: () => {
        if (generation !== generationRef.current) return;
        liveFollowRef.current = 0;
        // Even after the first visible rows the worker may have an unfinished
        // last line. Non-following legacy snapshots need the same flush.
        if (hasInput) {
          logParseWorker.current.postMessage({ generation, streamEnd: true });
        } else if (!canFollow) {
          commitEmptySnapshot(generation);
        } else {
          finishStream(generation);
        }
      }
    });
  };

  const applyTotalLines = (totalLines: number) => {
    totalPageRef.current = pageCount(totalLines, pageSize);
    // Following means sitting on the last page, so a longer log moves the
    // view with it.
    if (modeRef.current === 'follow') {
      pageRef.current = totalPageRef.current;
    }
    syncPagination();
  };

  const measure = useMemoizedFn(() => {
    measureTimerRef.current = null;
    // Measuring shares the range request, so outside following it would
    // cancel the page being read.
    if (
      modeRef.current !== 'follow' ||
      pageGenerationRef.current === generationRef.current
    ) {
      return;
    }
    measuredAtRef.current = Date.now();
    const generation = generationRef.current;
    fetchRange({ offset: 0, limit: 1 })
      .then((range) => {
        if (
          generation === generationRef.current &&
          typeof range?.totalLines === 'number'
        ) {
          applyTotalLines(range.totalLines);
        }
      })
      .catch(() => {
        // A failed background measurement leaves the last page count intact.
      });
  });

  /**
   * Re-measure a followed log, at most once every `MeasureInterval`.
   *
   * Output arriving is what makes the measurement stale, so that is what asks
   * for a new one -- a log that has gone quiet needs none and costs nothing.
   * Output inside the interval puts the measurement off to its end instead of
   * dropping it, so the last burst before a log goes quiet is still counted.
   *
   * Memoized because the only caller is the worker's message handler, which is
   * installed once: a plain closure would measure whichever stream `params`
   * named on the first render, not the one on screen.
   */
  const measureIfStale = useMemoizedFn(() => {
    if (measureTimerRef.current) {
      return;
    }
    const wait = measuredAtRef.current + MeasureInterval - Date.now();
    measureTimerRef.current = setTimeout(measure, Math.max(wait, 0));
  });

  // A later navigation can supersede a successful read before the worker
  // finishes parsing it. Commit its page number only alongside its rows.
  const commitRange = (generation: number) => {
    const pending = pendingPageRef.current;
    if (pending) {
      const { target, pos, totalLines } = pending;
      pendingPageRef.current = null;
      pageRef.current = target;
      if (typeof totalLines === 'number') {
        applyTotalLines(totalLines);
      } else {
        syncPagination();
      }
      if (!retainingRef.current) {
        setScrollPos([pos, target]);
        scrollPosRef.current = { pos, page: target };
      }
    }
    if (!retainingRef.current) setCurrentPageData(pageLinesRef.current);
    setLoading(false);
    commitPage(generation);
  };

  /**
   * Show one page by asking the worker for exactly its lines.
   *
   * `pos` is where the view lands on it once the lines are in.
   */
  const showPage = async (
    target: number,
    pos: ScrollPos,
    phase: 'initial' | 'page'
  ) => {
    const fromLiveTail =
      phase === 'page' &&
      liveFollowRef.current === generationRef.current &&
      dataGenerationRef.current === generationRef.current &&
      pageRef.current === totalPageRef.current;
    const generation = ++generationRef.current;
    if (phase === 'page') pageGenerationRef.current = generation;
    pendingPageRef.current = { target, pos };
    if (!retainingRef.current) setLoading(true);
    try {
      const range = await fetchRange(pageRange(target, pageSize));
      // Another navigation has taken the view since this read went out.
      if (!range || generation !== generationRef.current) {
        return;
      }
      const { text, totalLines } = range;
      if (!canFollow && !text && totalLines === 0) {
        commitEmptySnapshot(generation);
        return;
      }
      pendingPageRef.current = { target, pos, totalLines };
      // Every page parses from a clean slate, so a `\r` progress bar that
      // redraws across a page boundary renders as separate lines either side
      // of it. Carrying parser state over would mean replaying every earlier
      // page, which is the cost addressing lines by number exists to avoid.
      logParseWorker.current?.postMessage({
        generation,
        inputStr: text && !text.endsWith('\n') ? `${text}\n` : text,
        page: target,
        reset: true,
        isDownloading: isDownloading
      });
      if (!text) {
        pageLinesRef.current = [];
        commitRange(generation);
      }
    } catch (error: any) {
      if (generation !== generationRef.current) {
        return;
      }
      pendingPageRef.current = null;
      if (
        fromLiveTail ||
        props.onRequestError ||
        (phase === 'page' && error?.name === 'AbortError')
      ) {
        reportError(ChunkRequestError.from(error), phase);
        if (fromLiveTail && generationRef.current === generation) {
          resumeFollow('recovery');
        }
        return;
      }
      // A page that failed to load says why in its place, as a failed stream
      // does, so the page box and the screen agree on where the view is.
      const message = String(error?.message || error);
      pageRef.current = target;
      retainView(false);
      syncPagination();
      ansiStyleRef.current = {};
      pageLinesRef.current = parseLines([message]);
      setCurrentPageData(pageLinesRef.current);
      setLoading(false);
    }
  };

  const resumeFollow = (phase: 'stream' | 'page' | 'recovery') => {
    if (phase !== 'stream') {
      const generation = generationRef.current;
      props.onFollowResume?.();
      if (generation !== generationRef.current) return;
    }
    // Following owns the view from here, so a page read still on its way must
    // not land on it.
    pendingPageRef.current = null;
    rangeFetchRef.current?.abort?.();
    setLoading(false);
    modeRef.current = 'follow';
    tailBufferRef.current.reset();
    // The follow view is the last page, so the stream has to replay at least a
    // page of history: a shorter tail would show part of that page as all of
    // it, and a longer one re-reads history the page controls already reach.
    tail.current = Math.max(Number(defaultTail) || 0, pageSize);
    scrollPosRef.current = { pos: 'bottom', page: totalPageRef.current };
    createChunkConnection(phase === 'page' ? 'page' : 'stream');
  };

  /**
   * Land on a page, whichever control asked for it.
   *
   * Page numbers count from the start of the log, so the arrows and the jump
   * box resolve a number to the same range and therefore the same lines. The
   * last page is where following lives, and there the view is the newest page
   * worth of output instead; everything else is a read.
   *
   * `pos` is where the view lands: stepping back lands at the bottom, to read
   * on upwards from where the last page began.
   */
  const goToPage = useMemoizedFn((target: number, pos: ScrollPos = 'top') => {
    if (retainingRef.current) {
      resetPageInput();
      return;
    }
    const next = clampPage(target, totalPageRef.current);

    switch (
      navigationFor(modeRef.current, next, totalPageRef.current, canFollow)
    ) {
      case 'slice': {
        pageRef.current = next;
        getCurrent();
        setScrollPos([pos, next]);
        scrollPosRef.current = { pos, page: next };
        props.onPageLoaded?.();
        return;
      }
      case 'follow':
        resumeFollow('page');
        return;
      default:
        chunkRequedtRef.current?.current?.abort?.();
        modeRef.current = 'paged';
        showPage(next, pos, 'page');
    }
  });

  // Clicks that come faster than the reads step on from the page already on
  // its way, not the one still on screen.
  const getPrePage = useCallback(() => {
    goToPage((pendingPageRef.current?.target ?? pageRef.current) - 1, 'bottom');
  }, [goToPage]);

  const getNextPage = useCallback(() => {
    goToPage((pendingPageRef.current?.target ?? pageRef.current) + 1);
  }, [goToPage]);

  const handleonBackend = useCallback(() => {
    goToPage(totalPageRef.current, 'bottom');
  }, [goToPage]);

  const handleonToFirst = useCallback(() => {
    goToPage(1);
  }, [goToPage]);

  // Jumping to the last page lands where the last-page button does.
  const handleOnJump = useCallback(
    (target: number) => {
      goToPage(target, target >= totalPageRef.current ? 'bottom' : 'top');
    },
    [goToPage]
  );

  /** Open a session on the current url/params: measure the log, then read it. */
  const startSession = async () => {
    const generation = ++generationRef.current;
    const changed = targetRef.current !== resetKey;
    targetRef.current = resetKey;
    retainView(!changed && resetKey !== undefined && currentData.length > 0);
    if (!retainingRef.current && currentData.length) setCurrentPageData([]);
    setLoading(false);
    modeRef.current = 'paged';
    pageRef.current = totalPageRef.current = 1;
    syncPagination();
    pendingPageRef.current = null;
    measuredAtRef.current = Date.now();
    logsRef.current = [];
    pageLinesRef.current = [];
    ansiStyleRef.current = {};
    tailBufferRef.current.reset();
    scrollPosRef.current = { pos: 'bottom', page: 1 };
    loadMoreDone.current = false;
    lineCountRef.current = 0;
    tail.current = defaultTail;

    // Download progress addresses absolute screen rows. Replaying only a
    // physical line range loses the screen those cursor positions refer to.
    if (isDownloading && canFollow) {
      modeRef.current = 'download';
      tail.current = -1;
      createChunkConnection();
      return;
    }

    let totalLines: number | null = null;
    try {
      const range = await fetchRange({ offset: 0, limit: 1 });
      if (!range || generation !== generationRef.current) return;
      totalLines = range.totalLines;
    } catch (error: any) {
      if (generation !== generationRef.current) {
        return;
      }
      const failure = ChunkRequestError.from(error);
      if (props.onRequestError) {
        reportError(failure, 'initial');
      } else {
        retainView(false);
        syncPagination();
        setCurrentPageData(parseLines([failure.message]));
      }
      return;
    }

    modeRef.current = sessionMode(totalLines, canFollow);
    if (totalLines === null) {
      // The stream opens on its only page, which is what lets the view follow
      // it onto each newer page as the lines come in.
      createChunkConnection();
      return;
    }

    totalPageRef.current = pageCount(totalLines, pageSize);
    pageRef.current = totalPageRef.current;
    syncPagination();

    if (modeRef.current === 'follow') {
      resumeFollow('stream');
    } else {
      // A run read to its end is opened where it ended.
      showPage(totalPageRef.current, 'bottom', 'initial');
    }
  };

  const handleOnScroll = useMemoizedFn(
    async (data: { isTop: boolean; isBottom: boolean }) => {
      if (retainingRef.current) return;
      const { isTop, isBottom } = data;
      setIsAtTop(isTop);
      if (isBottom) {
        scrollPosRef.current = {
          pos: 'bottom',
          page: page
        };
      } else if (isTop) {
        scrollPosRef.current = {
          pos: 'top',
          page: page
        };
      } else {
        scrollPosRef.current = {
          pos: 'middle',
          page: page
        };
      }
      if (loading || !enableScorllLoad) {
        return;
      }

      // Reaching the top used to re-fetch the whole log to answer "show me
      // what came before". The arrows and the page box answer it a page at a
      // time now, so scrolling only records where the view is.
      if (modeRef.current !== 'legacy') {
        return;
      }

      if (
        logsRef.current.length > 0 &&
        lineCountRef.current < pageSize - 1 &&
        !loadMoreDone.current
      ) {
        return;
      }

      if (isTop && !loadMoreDone.current) {
        debounceLoading.cancel();
        tail.current = undefined;
        createChunkConnection('page');
        loadMoreDone.current = true;
        isLoadingMoreRef.current = true;
        clearScreen.current = true;
      }
    }
  );

  const debouncedScroll = useMemo(
    () =>
      _.throttle(() => {
        console.log('scrollPos===', scrollPos);
        if (scrollPos[0] === 'top' && scrollPosRef.current.pos === 'top') {
          logListRef.current?.scrollToTop();
        }
        if (scrollPosRef.current.pos === 'bottom') {
          logListRef.current?.scrollToBottom();
        }
      }, 150),
    [scrollPos]
  );

  useEffect(() => {
    debouncedScroll();
  }, [scrollPos, debouncedScroll]);

  useLayoutEffect(() => {
    logParseWorker.current?.terminate?.();

    logParseWorker.current = new Worker(
      new URL('./parse-worker.ts', import.meta.url),
      {
        type: 'module'
      }
    );

    logParseWorker.current.onmessage = (event: any) => {
      const { result, lines, append, reset, generation } = event.data;
      if (generation !== generationRef.current) return;
      if (event.data.streamEnd) {
        setCompletion({ generation });
        return;
      }

      if (reset) {
        ansiStyleRef.current = {};
      }
      const resultRows: LogRow[] = Array.isArray(result)
        ? parseLines(result)
        : [];
      if (dataGenerationRef.current !== generation) {
        const visible = resultRows.some(({ content, spans }) =>
          spans ? spans.some(({ text }) => text.trim()) : content.trim()
        );
        if (visible) {
          dataGenerationRef.current = generation;
          reportData();
          if (generation !== generationRef.current) return;
        } else if (
          modeRef.current === 'follow' ||
          retainingRef.current ||
          (pageGenerationRef.current === generation &&
            modeRef.current !== 'paged')
        ) {
          return;
        }
      }
      if (retainingRef.current) {
        retainView(false);
        syncPagination();
      }
      lineCountRef.current = lines;

      if (modeRef.current === 'download') {
        setCurrentPageData(resultRows);
        if (scrollPosRef.current.pos === 'bottom') {
          setScrollPos(['bottom', pageRef.current]);
        }
        debounceLoading();
        return;
      }

      if (modeRef.current === 'paged') {
        if (reset) {
          pageLinesRef.current = [];
        }
        pageLinesRef.current = append
          ? pageLinesRef.current.concat(resultRows)
          : resultRows;
        commitRange(generation);
        return;
      }

      if (modeRef.current === 'follow') {
        if (pageGenerationRef.current === generation) {
          pageGenerationRef.current = 0;
          pageRef.current = totalPageRef.current;
          syncPagination();
        }
        const buffer = tailBufferRef.current;
        if (reset) {
          buffer.reset();
        }
        if (append) {
          buffer.push(resultRows);
        } else {
          buffer.replace(resultRows);
        }

        // The live view is the newest page worth of output. How long the log
        // is has to be asked for -- a follow stream replays as much history as
        // it sees fit, so counting what arrives says nothing about the length.
        setCurrentPageData([...buffer.lastLines(pageSize)]);
        measureIfStale();
        if (scrollPosRef.current.pos === 'bottom') {
          setScrollPos(['bottom', pageRef.current]);
        }
        debounceLoading();
        return;
      }

      // apply this batch to the accumulated buffer in place:
      // - reset: worker was reset / screen cleared -> drop everything first
      // - append (line mode): push only the new lines (O(new lines))
      // - otherwise (screen mode): full replace, since rows can be rewritten
      // A legacy scroll request replays the full log. Its reset may have
      // arrived on an earlier, invisible batch, before commitPage can run.
      if (reset || pageGenerationRef.current === generation) {
        logsRef.current = [];
      }
      if (append) {
        const buffer = logsRef.current;
        for (const row of resultRows) {
          buffer.push(row);
        }
      } else {
        logsRef.current = resultRows;
      }
      const allLogs = logsRef.current;

      if (pageRef.current < 1) {
        pageRef.current = 1;
      }

      const oldTotalPage = totalPageRef.current;

      totalPageRef.current = Math.ceil(allLogs.length / pageSize);
      console.log(
        'onmessage===',
        isLoadingMoreRef.current,
        totalPageRef.current
      );
      if (isLoadingMoreRef.current) {
        pageRef.current = totalPageRef.current;
      } else if (
        pageRef.current === oldTotalPage &&
        scrollPosRef.current.pos === 'bottom'
      ) {
        scrollPosRef.current = {
          pos: 'bottom',
          page: pageRef.current
        };
        pageRef.current = totalPageRef.current;
        setScrollPos(['bottom', pageRef.current]);
      }

      const start = (pageRef.current - 1) * pageSize;
      const end = pageRef.current * pageSize;
      const currentLogs = allLogs.slice(start, end);

      setTotalPage(totalPageRef.current);
      setPage(pageRef.current);
      setCurrentPageData(currentLogs);
      debounceLoading();
      commitPage(generation);
    };

    return () => {
      if (logParseWorker.current) {
        logParseWorker.current.terminate();
      }
    };
  }, []);

  const requestParams = qs.stringify(params || {});
  // Invalidate the old callbacks and clear a changed target before paint.
  useLayoutEffect(() => {
    startSession();
    return cancelSession;
  }, [
    config.apiBaseUrl,
    url,
    isDownloading,
    requestParams,
    defaultTail,
    watchable,
    resetKey,
    reloadKey
  ]);

  // React may batch the final worker rows and EOF in a single render.
  // Notify the caller only after that render has committed the rows.
  useLayoutEffect(() => {
    if (completion?.generation !== generationRef.current) return;
    if (completion.emptySnapshot) props.onEmptySnapshot?.();
    else finishStream(completion.generation);
  }, [completion, finishStream]);

  return (
    <div className="logs-viewer-wrap-w2">
      <div className="wrap">
        <div>
          <LogsList
            ref={logListRef}
            dataList={currentData}
            diffHeight={diffHeight}
            onScroll={handleOnScroll}
          ></LogsList>
        </div>
        {loading && (
          <Spin
            size="middle"
            spinning={loading}
            className={classNames({
              loading: loading
            })}
          ></Spin>
        )}
        {!(isDownloading && canFollow) && totalPage > 1 && (
          <div className="pg">
            <div
              className={classNames('pg-inner', {
                'at-top': true
              })}
            >
              <LogsPagination
                page={page}
                disabled={navigationDisabled}
                resetKey={pageResetKey}
                total={totalPage}
                pageSize={pageSize}
                onNext={getNextPage}
                onPrev={getPrePage}
                onToFirst={handleonToFirst}
                onBackend={handleonBackend}
                onJump={handleOnJump}
              ></LogsPagination>
            </div>
          </div>
        )}
      </div>
    </div>
  );
});

export default LogsViewer;
