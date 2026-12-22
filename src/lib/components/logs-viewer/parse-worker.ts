import { controlSeqRegex } from './config';

const removeBrackets = (str: string) => {
  return str?.replace?.(/^\(…\)/, '');
};

const removeBracketsFromLine = (row: string) => {
  return row.startsWith('(…)') ? row.slice(3) : row;
};

interface StreamEnd {
  streamEnd: true;
  generation: number;
}

interface MessageProps {
  inputStr: string;
  generation?: number;
  reset?: boolean;
  page?: number;
  isComplete?: boolean;
  chunked?: boolean;
  progress?: number;
  percent?: number;
  isDownloading?: boolean;
}
export class AnsiParser {
  // Emit seam: in the worker this posts to the main thread; tests can override
  // it to capture the messages without a real Worker/`self`.
  public onMessage?: (message: any) => void;

  private cursorRow: number = 0;
  private cursorCol: number = 0;
  private screen: string[][] = [['']];
  private rawDataRows: number = 0;
  private uid: number = 0;
  private isProcessing: boolean = false;
  private taskQueue: (
    | StreamEnd
    | { input: string; reset: boolean; generation?: number }
  )[] = [];
  private page: number = 1;
  private progress: number = 0;
  private percent: number = 0;
  private isComplete: boolean = false;
  private chunked: boolean = true; // true: send data in chunks, false: send all data at once
  private reminder: string = '';
  private lines: string[] = [];
  isDownloading: boolean = false;
  private pageSize: number = 500;
  // signals the consumer to clear its accumulated lines before applying the
  // next emitted batch (set on reset / screen clear, cleared after one emit)
  private resetFlag: boolean = false;
  private colorMap = {
    '30': 'black',
    '31': 'red',
    '32': 'green',
    '33': 'yellow',
    '34': 'blue',
    '35': 'magenta',
    '36': 'cyan',
    '37': 'white'
  };

  constructor() {
    this.reset();
  }

  public reset() {
    this.cursorRow = 0;
    this.cursorCol = 0;
    this.screen = [['']];
    this.rawDataRows = 0;
    this.uid = this.uid + 1;
    this.lines = [];
    this.reminder = '';
    this.page = 1;
    this.resetFlag = true;
  }

  public setPage(page: number | undefined) {
    this.page = page ?? 1;
  }

  public setPercent(percent: number | undefined) {
    this.percent = percent ?? 0;
  }

  public setProgress(progress: number | undefined) {
    this.progress = progress ?? 0;
  }

  public setIsCompelete(isComplete: boolean) {
    this.isComplete = isComplete;
  }

  public setChunked(chunked: boolean) {
    this.chunked = chunked ?? true;
  }

  public setIsDownloading(isDownloading: boolean) {
    this.isDownloading = isDownloading;
  }

  private setId() {
    this.uid += 1;
    return this.uid;
  }

  private handleText(text: string) {
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (char === '\r') {
        const nextChar = text[i + 1];
        if (nextChar === '\n') {
          continue; // windows new line: \r\n
        } else {
          this.cursorCol = 0; // move to the beginning of the line
        }
      } else if (char === '\n') {
        this.rawDataRows++;
        this.cursorRow++;
        this.cursorCol = 0; // back to the beginning of the line
        if (!this.screen[this.cursorRow]) {
          this.screen[this.cursorRow] = [''];
        }
      } else {
        const currentLine =
          this.screen[this.cursorRow] || (this.screen[this.cursorRow] = ['']);
        currentLine[this.cursorCol] = char || '';
        this.cursorCol++;
      }
    }
  }

  private handleAnsiSequence(match: RegExpExecArray, isEnd: boolean) {
    const n = parseInt(match[1] || '1', 10);
    const m = parseInt(match[2] || '1', 10);
    const command = match[3];
    switch (command) {
      case 'A':
        this.cursorRow = Math.max(0, this.cursorRow - n);
        break;
      case 'B':
        this.cursorRow += n;
        break;
      case 'C': // move the cursor to the right
        this.cursorCol += n;
        break;
      case 'D': // move the cursor to the left
        this.cursorCol = Math.max(0, this.cursorCol - n);
        break;
      case 'H': // move the cursor to the specified position (n, m)
        this.cursorRow = Math.max(0, n - 1);
        this.cursorCol = Math.max(0, m - 1);
        break;
      case 'J': // clear the screen
        if (n === 2) {
          this.reset();
        }
        break;
      case 'm':
        // if (match[1] === '0') {
        //   currentStyle = '';
        // } else if (colorMap[match[1]]) {
        //   currentStyle = `color: ${colorMap[match[1]]};`;
        // }
        break;
    }

    while (this.screen.length <= this.cursorRow && !isEnd) {
      this.screen.push(['']);
    }
    while (this.screen[this.cursorRow]!.length <= this.cursorCol && !isEnd) {
      this.screen[this.cursorRow]!.push('');
    }
  }

  private processInput(input: string) {
    // Hold back a trailing, not-yet-terminated control sequence so it is not
    // mis-parsed as literal text when a chunk boundary splits it (e.g. chunk
    // ends with "\x1b[1;2" and the terminating "H" arrives in the next chunk).
    // The held part is returned as `remainder` and re-joined with the next
    // chunk by processQueue.
    const partialMatch = /\x1b(\[[\d;]*)?$/.exec(input);
    let remainder = '';
    if (partialMatch) {
      remainder = input.slice(partialMatch.index);
      input = input.slice(0, partialMatch.index);
    }

    // controlSeqRegex is a shared /g instance; make sure we start from the
    // beginning in case a prior run left lastIndex advanced.
    controlSeqRegex.lastIndex = 0;

    let match: RegExpExecArray | null;
    let lastIndex = 0;

    while ((match = controlSeqRegex.exec(input)) !== null) {
      const textBeforeControl = input.slice(lastIndex, match.index);
      this.handleText(textBeforeControl);

      lastIndex = controlSeqRegex.lastIndex;

      this.handleAnsiSequence(match, lastIndex === input.length - 1);
    }

    const remainingText = input.slice(lastIndex);
    this.handleText(remainingText);

    // const result = this.screen.map((row, index) => ({
    //   content: removeBracketsFromLine(row.join('')),
    //   uid: `${this.page}-${index}`
    // }));
    const result = this.screen.map((row, index) =>
      removeBracketsFromLine(row.join(''))
    );

    return {
      data: result,
      lines: this.rawDataRows,
      remainder
    };
  }

  private getScreenText() {
    const result = this.screen
      .map((row) => removeBracketsFromLine(row.join('')))
      .join('\n');
    return result;
  }

  private processInputByLine(input: string): {
    data: string[];
    lines: number;
    remainder: string;
  } {
    const lines = input?.split(/\r?\n/) || [];
    const remainder = lines.pop() || '';

    this.rawDataRows += lines.length;
    // only the non-chunked completion path needs the full accumulated buffer
    // (getAllLines); the chunked path emits incrementally, so skip retaining
    // every line in the worker to keep memory linear instead of 2x.
    if (!this.chunked) {
      lines.forEach((line) => {
        this.lines.push(line);
      });
    }

    return {
      data: lines,
      lines: this.rawDataRows,
      remainder
    };
  }

  private getAllLines() {
    return this.lines.join('\n');
  }

  private emit(message: any) {
    if (typeof self !== 'undefined' && typeof self.postMessage === 'function') {
      self.postMessage(message);
    }
    this.onMessage?.(message);
  }

  private async processQueue(): Promise<void> {
    if (this.isProcessing) {
      return;
    }

    this.isProcessing = true;

    while (this.taskQueue.length > 0) {
      const task = this.taskQueue.shift()!;
      const end = 'streamEnd' in task;
      // Only line mode holds back an unfinished row. In download mode the
      // screen is already visible and the remainder is a partial control.
      if (end && (this.isDownloading || !this.reminder)) {
        this.emit(task);
        continue;
      }
      // A reset takes effect where it was queued: output queued before it is
      // still parsed, and emitted, on the state it arrived with.
      if (!end && task.reset) {
        this.reset();
      }
      // Prepend the carried-over remainder for both paths: in line mode it is
      // the trailing partial line, in download mode it is a partial ANSI
      // control sequence that was split across the chunk boundary.
      const input = this.reminder + (end ? '\n' : task.input);
      // Clear immediately on consumption: if processing throws below, the stale
      // remainder must not be prepended again to the next chunk.
      this.reminder = '';

      if (input) {
        try {
          const result = this.isDownloading
            ? this.processInput(input)
            : this.processInputByLine(input);
          this.reminder = result.remainder;

          if (this.chunked) {
            // line mode (processInputByLine) is append-only, so emit just this
            // batch's new lines; screen mode (processInput) can rewrite earlier
            // rows, so it still emits the full screen for a full replace.
            this.emit({
              generation: task.generation,
              result: result.data,
              lines: result.lines,
              append: !this.isDownloading,
              reset: this.resetFlag
            });
            this.resetFlag = false;
          } else if (!this.isComplete) {
            this.emit({
              result: '',
              percent: this.percent,
              isComplete: false
            });
          }
        } catch (error) {
          console.error('Error processing input:', error);
        }
      }

      if (end) this.emit(task);
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    }

    this.isProcessing = false;
    if (this.taskQueue.length > 0) {
      this.processQueue();
    } else if (this.isComplete && !this.chunked) {
      this.emit({
        result: this.getAllLines(),
        percent: this.percent,
        isComplete: true
      });
      this.reset();
    }
  }

  public enqueueEnd(end: StreamEnd) {
    this.taskQueue.push(end);
    this.processQueue();
  }

  public enqueueData(input: string, reset = false, generation?: number): void {
    this.taskQueue.push({ input, reset, generation });
    if (!this.isProcessing) {
      this.processQueue();
    }
  }
}
// Only wire up the worker message handlers when running inside an actual
// Worker context (`self` exists). When imported from tests in Node this block
// is skipped and the exported `AnsiParser` is used directly.
if (
  typeof self !== 'undefined' &&
  typeof self.addEventListener === 'function'
) {
  const parser = new AnsiParser();

  self.onmessage = function (event: MessageEvent<MessageProps | StreamEnd>) {
    if ('streamEnd' in event.data) {
      parser.enqueueEnd(event.data);
      return;
    }
    const {
      inputStr,
      generation,
      reset,
      page,
      isComplete = false,
      chunked = true,
      percent = 0,
      isDownloading = false
    } = event.data;

    parser.setIsDownloading(isDownloading);
    parser.setPage(page);
    parser.setIsCompelete(isComplete);
    parser.setChunked(chunked);
    parser.setPercent(percent);
    parser.enqueueData(inputStr, reset, generation);
  };

  self.onerror = function (event) {
    console.error('parse logs error===', event);
  };
}
