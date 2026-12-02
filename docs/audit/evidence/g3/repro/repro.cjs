var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod) => function __require() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// node_modules/moment/moment.js
var require_moment = __commonJS({
  "node_modules/moment/moment.js"(exports2, module2) {
    (function(global, factory) {
      typeof exports2 === "object" && typeof module2 !== "undefined" ? module2.exports = factory() : typeof define === "function" && define.amd ? define(factory) : global.moment = factory();
    })(exports2, (function() {
      "use strict";
      var hookCallback;
      function hooks() {
        return hookCallback.apply(null, arguments);
      }
      function setHookCallback(callback) {
        hookCallback = callback;
      }
      function isArray(input) {
        return input instanceof Array || Object.prototype.toString.call(input) === "[object Array]";
      }
      function isObject2(input) {
        return input != null && Object.prototype.toString.call(input) === "[object Object]";
      }
      function hasOwnProp(a, b) {
        return Object.prototype.hasOwnProperty.call(a, b);
      }
      function isObjectEmpty(obj) {
        if (Object.getOwnPropertyNames) {
          return Object.getOwnPropertyNames(obj).length === 0;
        } else {
          var k;
          for (k in obj) {
            if (hasOwnProp(obj, k)) {
              return false;
            }
          }
          return true;
        }
      }
      function isUndefined(input) {
        return input === void 0;
      }
      function isNumber(input) {
        return typeof input === "number" || Object.prototype.toString.call(input) === "[object Number]";
      }
      function isDate(input) {
        return input instanceof Date || Object.prototype.toString.call(input) === "[object Date]";
      }
      function map(arr, fn) {
        var res = [], i, arrLen = arr.length;
        for (i = 0; i < arrLen; ++i) {
          res.push(fn(arr[i], i));
        }
        return res;
      }
      function extend(a, b) {
        for (var i in b) {
          if (hasOwnProp(b, i)) {
            a[i] = b[i];
          }
        }
        if (hasOwnProp(b, "toString")) {
          a.toString = b.toString;
        }
        if (hasOwnProp(b, "valueOf")) {
          a.valueOf = b.valueOf;
        }
        return a;
      }
      function createUTC(input, format2, locale2, strict) {
        return createLocalOrUTC(input, format2, locale2, strict, true).utc();
      }
      function defaultParsingFlags() {
        return {
          empty: false,
          unusedTokens: [],
          unusedInput: [],
          overflow: -2,
          charsLeftOver: 0,
          nullInput: false,
          invalidEra: null,
          invalidMonth: null,
          invalidOffset: null,
          invalidFormat: false,
          userInvalidated: false,
          iso: false,
          parsedDateParts: [],
          era: null,
          meridiem: null,
          rfc2822: false,
          weekdayMismatch: false
        };
      }
      function getParsingFlags(m) {
        if (m._pf == null) {
          m._pf = defaultParsingFlags();
        }
        return m._pf;
      }
      var some;
      if (Array.prototype.some) {
        some = Array.prototype.some;
      } else {
        some = function(fun) {
          var t = Object(this), len = t.length >>> 0, i;
          for (i = 0; i < len; i++) {
            if (i in t && fun.call(this, t[i], i, t)) {
              return true;
            }
          }
          return false;
        };
      }
      function isValid$2(m) {
        var flags = null, parsedParts = false, isNowValid = m._d && !isNaN(m._d.getTime());
        if (isNowValid) {
          flags = getParsingFlags(m);
          parsedParts = some.call(flags.parsedDateParts, function(i) {
            return i != null;
          });
          isNowValid = flags.overflow < 0 && !flags.empty && !flags.invalidEra && !flags.invalidMonth && !flags.invalidOffset && !flags.invalidWeekday && !flags.weekdayMismatch && !flags.nullInput && !flags.invalidFormat && !flags.userInvalidated && (!flags.meridiem || flags.meridiem && parsedParts);
          if (m._strict) {
            isNowValid = isNowValid && flags.charsLeftOver === 0 && flags.unusedTokens.length === 0 && flags.bigHour === void 0;
          }
        }
        if (Object.isFrozen == null || !Object.isFrozen(m)) {
          m._isValid = isNowValid;
        } else {
          return isNowValid;
        }
        return m._isValid;
      }
      function createInvalid$1(flags) {
        var m = createUTC(NaN);
        if (flags != null) {
          extend(getParsingFlags(m), flags);
        } else {
          getParsingFlags(m).userInvalidated = true;
        }
        return m;
      }
      var momentProperties = hooks.momentProperties = [], updateInProgress = false;
      function copyConfig(to2, from2) {
        var i, prop, val, momentPropertiesLen = momentProperties.length;
        if (!isUndefined(from2._isAMomentObject)) {
          to2._isAMomentObject = from2._isAMomentObject;
        }
        if (!isUndefined(from2._i)) {
          to2._i = from2._i;
        }
        if (!isUndefined(from2._f)) {
          to2._f = from2._f;
        }
        if (!isUndefined(from2._l)) {
          to2._l = from2._l;
        }
        if (!isUndefined(from2._strict)) {
          to2._strict = from2._strict;
        }
        if (!isUndefined(from2._tzm)) {
          to2._tzm = from2._tzm;
        }
        if (!isUndefined(from2._isUTC)) {
          to2._isUTC = from2._isUTC;
        }
        if (!isUndefined(from2._offset)) {
          to2._offset = from2._offset;
        }
        if (!isUndefined(from2._pf)) {
          to2._pf = getParsingFlags(from2);
        }
        if (!isUndefined(from2._locale)) {
          to2._locale = from2._locale;
        }
        if (momentPropertiesLen > 0) {
          for (i = 0; i < momentPropertiesLen; i++) {
            prop = momentProperties[i];
            val = from2[prop];
            if (!isUndefined(val)) {
              to2[prop] = val;
            }
          }
        }
        return to2;
      }
      function Moment(config) {
        copyConfig(this, config);
        this._d = new Date(config._d != null ? config._d.getTime() : NaN);
        if (!this.isValid()) {
          this._d = /* @__PURE__ */ new Date(NaN);
        }
        if (updateInProgress === false) {
          updateInProgress = true;
          hooks.updateOffset(this);
          updateInProgress = false;
        }
      }
      function isMoment(obj) {
        return obj instanceof Moment || obj != null && obj._isAMomentObject != null;
      }
      function warn(msg) {
        if (hooks.suppressDeprecationWarnings === false && typeof console !== "undefined" && console.warn) {
          console.warn("Deprecation warning: " + msg);
        }
      }
      function deprecate(msg, fn) {
        var firstTime = true;
        return extend(function() {
          if (hooks.deprecationHandler != null) {
            hooks.deprecationHandler(null, msg);
          }
          if (firstTime) {
            var args = [], arg, i, key, argLen = arguments.length;
            for (i = 0; i < argLen; i++) {
              arg = "";
              if (typeof arguments[i] === "object") {
                arg += "\n[" + i + "] ";
                for (key in arguments[0]) {
                  if (hasOwnProp(arguments[0], key)) {
                    arg += key + ": " + arguments[0][key] + ", ";
                  }
                }
                arg = arg.slice(0, -2);
              } else {
                arg = arguments[i];
              }
              args.push(arg);
            }
            warn(
              msg + "\nArguments: " + Array.prototype.slice.call(args).join("") + "\n" + new Error().stack
            );
            firstTime = false;
          }
          return fn.apply(this, arguments);
        }, fn);
      }
      var deprecations = {};
      function deprecateSimple(name, msg) {
        if (hooks.deprecationHandler != null) {
          hooks.deprecationHandler(name, msg);
        }
        if (!deprecations[name]) {
          warn(msg + "\n" + new Error().stack);
          deprecations[name] = true;
        }
      }
      hooks.suppressDeprecationWarnings = false;
      hooks.deprecationHandler = null;
      function isFunction(input) {
        return typeof Function !== "undefined" && input instanceof Function || Object.prototype.toString.call(input) === "[object Function]";
      }
      var aliases = {
        D: "date",
        dates: "date",
        date: "date",
        d: "day",
        days: "day",
        day: "day",
        e: "weekday",
        weekdays: "weekday",
        weekday: "weekday",
        E: "isoWeekday",
        isoweekdays: "isoWeekday",
        isoweekday: "isoWeekday",
        DDD: "dayOfYear",
        dayofyears: "dayOfYear",
        dayofyear: "dayOfYear",
        h: "hour",
        hours: "hour",
        hour: "hour",
        ms: "millisecond",
        milliseconds: "millisecond",
        millisecond: "millisecond",
        m: "minute",
        minutes: "minute",
        minute: "minute",
        M: "month",
        months: "month",
        month: "month",
        Q: "quarter",
        quarters: "quarter",
        quarter: "quarter",
        s: "second",
        seconds: "second",
        second: "second",
        gg: "weekYear",
        weekyears: "weekYear",
        weekyear: "weekYear",
        GG: "isoWeekYear",
        isoweekyears: "isoWeekYear",
        isoweekyear: "isoWeekYear",
        w: "week",
        weeks: "week",
        week: "week",
        W: "isoWeek",
        isoweeks: "isoWeek",
        isoweek: "isoWeek",
        y: "year",
        years: "year",
        year: "year"
      };
      function normalizeUnits(units) {
        return typeof units === "string" ? aliases[units] || aliases[units.toLowerCase()] : void 0;
      }
      function normalizeObjectUnits(inputObject) {
        var normalizedInput = {}, normalizedProp, prop;
        for (prop in inputObject) {
          if (hasOwnProp(inputObject, prop)) {
            normalizedProp = normalizeUnits(prop);
            if (normalizedProp) {
              normalizedInput[normalizedProp] = inputObject[prop];
            }
          }
        }
        return normalizedInput;
      }
      var priorities = {
        date: 9,
        day: 11,
        weekday: 11,
        isoWeekday: 11,
        dayOfYear: 4,
        hour: 13,
        millisecond: 16,
        minute: 14,
        month: 8,
        quarter: 7,
        second: 15,
        weekYear: 1,
        isoWeekYear: 1,
        week: 5,
        isoWeek: 5,
        year: 1
      };
      function getPrioritizedUnits(unitsObj) {
        var units = [], u;
        for (u in unitsObj) {
          if (hasOwnProp(unitsObj, u)) {
            units.push({ unit: u, priority: priorities[u] });
          }
        }
        units.sort(function(a, b) {
          return a.priority - b.priority;
        });
        return units;
      }
      function zeroFill(number, targetLength, forceSign) {
        var absNumber = "" + Math.abs(number), zerosToFill = targetLength - absNumber.length, sign2 = number >= 0;
        return (sign2 ? forceSign ? "+" : "" : "-") + Math.pow(10, Math.max(0, zerosToFill)).toString().substr(1) + absNumber;
      }
      var formattingTokens = /(\[[^\[]*\])|(\\e)|(\\)?(eHHmm|[Hh]mm(ss)?|Mo|MM?M?M?|Do|DDDo|DD?D?D?|ddd?d?|do?|w[o|w]?|W[o|W]?|Qo?|N{1,5}|YYYYYY|YYYYY|YYYY|YY|y{2,4}|yo?|gg(ggg?)?|GG(GGG?)?|e|E|a|A|hh?|HH?|kk?|mm?|ss?|S{1,9}|x|X|zz?|ZZ?|.)/g, localFormattingTokens = /(\[[^\[]*\])|(\\)?(LTS|LT|LL?L?L?|l{1,4})/g, formatFunctions = {}, formatTokenFunctions = {};
      function addFormatToken(token2, padded, ordinal2, callback) {
        var func = callback;
        if (typeof callback === "string") {
          func = function() {
            return this[callback]();
          };
        }
        if (token2) {
          formatTokenFunctions[token2] = func;
        }
        if (padded) {
          formatTokenFunctions[padded[0]] = function() {
            return zeroFill(func.apply(this, arguments), padded[1], padded[2]);
          };
        }
        if (ordinal2) {
          formatTokenFunctions[ordinal2] = function() {
            return this.localeData().ordinal(
              func.apply(this, arguments),
              token2
            );
          };
        }
      }
      function removeFormattingTokens(input) {
        if (input.match(/\[[\s\S]/)) {
          return input.replace(/^\[|\]$/g, "");
        }
        return input.replace(/\\/g, "");
      }
      function makeFormatFunction(format2) {
        var array = format2.match(formattingTokens), i, length;
        for (i = 0, length = array.length; i < length; i++) {
          if (formatTokenFunctions[array[i]]) {
            array[i] = formatTokenFunctions[array[i]];
          } else {
            array[i] = removeFormattingTokens(array[i]);
          }
        }
        return function(mom) {
          var output = "", i2;
          for (i2 = 0; i2 < length; i2++) {
            output += isFunction(array[i2]) ? array[i2].call(mom, format2) : array[i2];
          }
          return output;
        };
      }
      function formatMoment(m, format2) {
        if (!m.isValid()) {
          return m.localeData().invalidDate();
        }
        format2 = expandFormat(format2, m.localeData());
        var cacheKey = "$" + format2;
        if (!hasOwnProp(formatFunctions, cacheKey)) {
          formatFunctions[cacheKey] = makeFormatFunction(format2);
        }
        return formatFunctions[cacheKey](m);
      }
      function expandFormat(format2, locale2) {
        var i = 5;
        function replaceLongDateFormatTokens(input) {
          return locale2.longDateFormat(input) || input;
        }
        localFormattingTokens.lastIndex = 0;
        while (i >= 0 && localFormattingTokens.test(format2)) {
          format2 = format2.replace(
            localFormattingTokens,
            replaceLongDateFormatTokens
          );
          localFormattingTokens.lastIndex = 0;
          i -= 1;
        }
        return format2;
      }
      var match1 = /\d/, match2 = /\d\d/, match3 = /\d{3}/, match4 = /\d{4}/, match6 = /[+-]?\d{6}/, match1to2 = /\d\d?/, match3to4 = /\d\d\d\d?/, match5to6 = /\d\d\d\d\d\d?/, match1to3 = /\d{1,3}/, match1to4 = /\d{1,4}/, match1to6 = /[+-]?\d{1,6}/, matchUnsigned = /\d+/, matchSigned = /[+-]?\d+/, matchOffset = /Z|[+-]\d\d:?\d\d/gi, matchShortOffset = /Z|[+-]\d\d(?::?\d\d)?/gi, matchTimestamp = /[+-]?\d+(\.\d{1,3})?/, matchWord = /[0-9]{0,256}['a-z\u00A0-\u05FF\u0700-\uD7FF\uF900-\uFDCF\uFDF0-\uFF07\uFF10-\uFFEF]{1,256}|[\u0600-\u06FF\/]{1,256}(\s*?[\u0600-\u06FF]{1,256}){1,2}/i, match1to2NoLeadingZero = /^[1-9]\d?/, match1to2HasZero = /^([1-9]\d|\d)/, regexes;
      regexes = {};
      function addRegexToken(token2, regex, strictRegex) {
        regexes[token2] = isFunction(regex) ? regex : function(isStrict, localeData2) {
          return isStrict && strictRegex ? strictRegex : regex;
        };
      }
      function getParseRegexForToken(token2, config) {
        if (!hasOwnProp(regexes, token2)) {
          return new RegExp(unescapeFormat(token2));
        }
        return regexes[token2](config._strict, config._locale);
      }
      function unescapeFormat(s) {
        return regexEscape(
          s.replace("\\", "").replace(
            /\\(\[)|\\(\])|\[([^\]\[]*)\]|\\(.)/g,
            function(matched, p1, p2, p3, p4) {
              return p1 || p2 || p3 || p4;
            }
          )
        );
      }
      function regexEscape(s) {
        return s.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
      }
      function absFloor(number) {
        if (number < 0) {
          return Math.ceil(number) || 0;
        } else {
          return Math.floor(number);
        }
      }
      function toInt(argumentForCoercion) {
        var coercedNumber = +argumentForCoercion, value = 0;
        if (coercedNumber !== 0 && isFinite(coercedNumber)) {
          value = absFloor(coercedNumber);
        }
        return value;
      }
      var tokens = {};
      function addParseToken(token2, callback) {
        var i, func = callback, tokenLen;
        if (typeof token2 === "string") {
          token2 = [token2];
        }
        if (isNumber(callback)) {
          func = function(input, array) {
            array[callback] = toInt(input);
          };
        }
        tokenLen = token2.length;
        for (i = 0; i < tokenLen; i++) {
          tokens[token2[i]] = func;
        }
      }
      function addWeekParseToken(token2, callback) {
        addParseToken(token2, function(input, array, config, token3) {
          config._w = config._w || {};
          callback(input, config._w, config, token3);
        });
      }
      function addTimeToArrayFromToken(token2, input, config) {
        if (input != null && hasOwnProp(tokens, token2)) {
          tokens[token2](input, config._a, config, token2);
        }
      }
      function isLeapYear(year) {
        return year % 4 === 0 && year % 100 !== 0 || year % 400 === 0;
      }
      var YEAR = 0, MONTH = 1, DATE = 2, HOUR = 3, MINUTE = 4, SECOND = 5, MILLISECOND = 6, WEEK = 7, WEEKDAY = 8;
      addFormatToken("Y", 0, 0, function() {
        var y = this.year();
        return y <= 9999 ? zeroFill(y, 4) : "+" + y;
      });
      addFormatToken(0, ["YY", 2], 0, function() {
        return this.year() % 100;
      });
      addFormatToken(0, ["YYYY", 4], 0, "year");
      addFormatToken(0, ["YYYYY", 5], 0, "year");
      addFormatToken(0, ["YYYYYY", 6, true], 0, "year");
      addRegexToken("Y", matchSigned);
      addRegexToken("YY", match1to2, match2);
      addRegexToken("YYYY", match1to4, match4);
      addRegexToken("YYYYY", match1to6, match6);
      addRegexToken("YYYYYY", match1to6, match6);
      addParseToken(["YYYYY", "YYYYYY"], YEAR);
      addParseToken("YYYY", function(input, array) {
        array[YEAR] = input.length === 2 ? hooks.parseTwoDigitYear(input) : toInt(input);
      });
      addParseToken("YY", function(input, array) {
        array[YEAR] = hooks.parseTwoDigitYear(input);
      });
      addParseToken("Y", function(input, array) {
        array[YEAR] = parseInt(input, 10);
      });
      function daysInYear(year) {
        return isLeapYear(year) ? 366 : 365;
      }
      hooks.parseTwoDigitYear = function(input) {
        return toInt(input) + (toInt(input) > 68 ? 1900 : 2e3);
      };
      var getSetYear = makeGetSet("FullYear", true);
      function getIsLeapYear() {
        return isLeapYear(this.year());
      }
      function makeGetSet(unit, keepTime) {
        return function(value) {
          if (value != null) {
            set$1(this, unit, value);
            hooks.updateOffset(this, keepTime);
            return this;
          } else {
            return get$2(this, unit);
          }
        };
      }
      function get$2(mom, unit) {
        if (!mom.isValid()) {
          return NaN;
        }
        var d = mom._d, isUTC = mom._isUTC;
        switch (unit) {
          case "Milliseconds":
            return isUTC ? d.getUTCMilliseconds() : d.getMilliseconds();
          case "Seconds":
            return isUTC ? d.getUTCSeconds() : d.getSeconds();
          case "Minutes":
            return isUTC ? d.getUTCMinutes() : d.getMinutes();
          case "Hours":
            return isUTC ? d.getUTCHours() : d.getHours();
          case "Date":
            return isUTC ? d.getUTCDate() : d.getDate();
          case "Day":
            return isUTC ? d.getUTCDay() : d.getDay();
          case "Month":
            return isUTC ? d.getUTCMonth() : d.getMonth();
          case "FullYear":
            return isUTC ? d.getUTCFullYear() : d.getFullYear();
          default:
            return NaN;
        }
      }
      function set$1(mom, unit, value) {
        var d, isUTC, year, month, date;
        if (!mom.isValid() || isNaN(value)) {
          return;
        }
        d = mom._d;
        isUTC = mom._isUTC;
        switch (unit) {
          case "Milliseconds":
            return void (isUTC ? d.setUTCMilliseconds(value) : d.setMilliseconds(value));
          case "Seconds":
            return void (isUTC ? d.setUTCSeconds(value) : d.setSeconds(value));
          case "Minutes":
            return void (isUTC ? d.setUTCMinutes(value) : d.setMinutes(value));
          case "Hours":
            return void (isUTC ? d.setUTCHours(value) : d.setHours(value));
          case "Date":
            return void (isUTC ? d.setUTCDate(value) : d.setDate(value));
          // case 'Day': // Not real
          //    return void (isUTC ? d.setUTCDay(value) : d.setDay(value));
          // case 'Month': // Not used because we need to pass two variables
          //     return void (isUTC ? d.setUTCMonth(value) : d.setMonth(value));
          case "FullYear":
            break;
          // See below ...
          default:
            return;
        }
        year = value;
        month = mom.month();
        date = mom.date();
        date = date === 29 && month === 1 && !isLeapYear(year) ? 28 : date;
        void (isUTC ? d.setUTCFullYear(year, month, date) : d.setFullYear(year, month, date));
      }
      function stringGet(units) {
        units = normalizeUnits(units);
        if (isFunction(this[units])) {
          return this[units]();
        }
        return this;
      }
      function stringSet(units, value) {
        if (typeof units === "object") {
          units = normalizeObjectUnits(units);
          var prioritized = getPrioritizedUnits(units), i, prioritizedLen = prioritized.length;
          for (i = 0; i < prioritizedLen; i++) {
            this[prioritized[i].unit](units[prioritized[i].unit]);
          }
        } else {
          units = normalizeUnits(units);
          if (isFunction(this[units])) {
            return this[units](value);
          }
        }
        return this;
      }
      function mod$1(n, x) {
        return (n % x + x) % x;
      }
      var indexOf;
      if (Array.prototype.indexOf) {
        indexOf = Array.prototype.indexOf;
      } else {
        indexOf = function(o) {
          var i;
          for (i = 0; i < this.length; ++i) {
            if (this[i] === o) {
              return i;
            }
          }
          return -1;
        };
      }
      function daysInMonth(year, month) {
        if (isNaN(year) || isNaN(month)) {
          return NaN;
        }
        var modMonth = mod$1(month, 12);
        year += (month - modMonth) / 12;
        return modMonth === 1 ? isLeapYear(year) ? 29 : 28 : 31 - modMonth % 7 % 2;
      }
      addFormatToken("M", ["MM", 2], "Mo", function() {
        return this.month() + 1;
      });
      addFormatToken("MMM", 0, 0, function(format2) {
        return this.localeData().monthsShort(this, format2);
      });
      addFormatToken("MMMM", 0, 0, function(format2) {
        return this.localeData().months(this, format2);
      });
      addRegexToken("M", match1to2, match1to2NoLeadingZero);
      addRegexToken("MM", match1to2, match2);
      addRegexToken("MMM", function(isStrict, locale2) {
        return locale2.monthsShortRegex(isStrict);
      });
      addRegexToken("MMMM", function(isStrict, locale2) {
        return locale2.monthsRegex(isStrict);
      });
      addParseToken(["M", "MM"], function(input, array) {
        array[MONTH] = toInt(input) - 1;
      });
      addParseToken(["MMM", "MMMM"], function(input, array, config, token2) {
        var month = config._locale.monthsParse(input, token2, config._strict);
        if (month != null) {
          array[MONTH] = month;
        } else {
          getParsingFlags(config).invalidMonth = input;
        }
      });
      var defaultLocaleMonths = "January_February_March_April_May_June_July_August_September_October_November_December".split(
        "_"
      ), defaultLocaleMonthsShort = "Jan_Feb_Mar_Apr_May_Jun_Jul_Aug_Sep_Oct_Nov_Dec".split("_"), MONTHS_IN_FORMAT = /D[oD]?(\[[^\[\]]*\]|\s)+MMMM?/, defaultMonthsShortRegex = matchWord, defaultMonthsRegex = matchWord, monthsParseProperties = [
        "monthsParse",
        "longMonthsParse",
        "shortMonthsParse",
        "monthsRegex",
        "monthsShortRegex",
        "monthsStrictRegex",
        "monthsShortStrictRegex"
      ];
      function clearMonthsParseCache(locale2, config) {
        var i, prop;
        for (i = 0; i < monthsParseProperties.length; i++) {
          prop = monthsParseProperties[i];
          if (!hasOwnProp(config, prop)) {
            delete locale2["_" + prop];
          }
        }
      }
      function localeMonths(m, format2) {
        if (!m) {
          return isArray(this._months) ? this._months : this._months["standalone"];
        }
        return isArray(this._months) ? this._months[m.month()] : this._months[(this._months.isFormat || MONTHS_IN_FORMAT).test(format2) ? "format" : "standalone"][m.month()];
      }
      function localeMonthsShort(m, format2) {
        if (!m) {
          return isArray(this._monthsShort) ? this._monthsShort : this._monthsShort["standalone"];
        }
        return isArray(this._monthsShort) ? this._monthsShort[m.month()] : this._monthsShort[MONTHS_IN_FORMAT.test(format2) ? "format" : "standalone"][m.month()];
      }
      function handleStrictParse$1(monthName, format2, strict) {
        var i, ii, mom, llc = monthName.toLocaleLowerCase();
        if (!this._monthsParse) {
          this._monthsParse = [];
          this._longMonthsParse = [];
          this._shortMonthsParse = [];
          for (i = 0; i < 12; ++i) {
            mom = createUTC([2e3, i]);
            this._shortMonthsParse[i] = this.monthsShort(
              mom,
              ""
            ).toLocaleLowerCase();
            this._longMonthsParse[i] = this.months(mom, "").toLocaleLowerCase();
          }
        }
        if (strict) {
          if (format2 === "MMM") {
            ii = indexOf.call(this._shortMonthsParse, llc);
            return ii !== -1 ? ii : null;
          } else {
            ii = indexOf.call(this._longMonthsParse, llc);
            return ii !== -1 ? ii : null;
          }
        } else {
          if (format2 === "MMM") {
            ii = indexOf.call(this._shortMonthsParse, llc);
            if (ii !== -1) {
              return ii;
            }
            ii = indexOf.call(this._longMonthsParse, llc);
            return ii !== -1 ? ii : null;
          } else {
            ii = indexOf.call(this._longMonthsParse, llc);
            if (ii !== -1) {
              return ii;
            }
            ii = indexOf.call(this._shortMonthsParse, llc);
            return ii !== -1 ? ii : null;
          }
        }
      }
      function localeMonthsParse(monthName, format2, strict) {
        var i, mom, regex;
        if (this._monthsParseExact) {
          return handleStrictParse$1.call(this, monthName, format2, strict);
        }
        if (!this._monthsParse) {
          this._monthsParse = [];
          this._longMonthsParse = [];
          this._shortMonthsParse = [];
        }
        for (i = 0; i < 12; i++) {
          mom = createUTC([2e3, i]);
          if (strict && !this._longMonthsParse[i]) {
            this._longMonthsParse[i] = new RegExp(
              "^" + this.months(mom, "").replace(".", "") + "$",
              "i"
            );
            this._shortMonthsParse[i] = new RegExp(
              "^" + this.monthsShort(mom, "").replace(".", "") + "$",
              "i"
            );
          }
          if (!strict && !this._monthsParse[i]) {
            regex = "^" + this.months(mom, "") + "|^" + this.monthsShort(mom, "");
            this._monthsParse[i] = new RegExp(regex.replace(".", ""), "i");
          }
          if (strict && format2 === "MMMM" && this._longMonthsParse[i].test(monthName)) {
            return i;
          } else if (strict && format2 === "MMM" && this._shortMonthsParse[i].test(monthName)) {
            return i;
          } else if (!strict && this._monthsParse[i].test(monthName)) {
            return i;
          }
        }
      }
      function setMonth(mom, value) {
        if (!mom.isValid()) {
          return mom;
        }
        if (typeof value === "string") {
          if (/^\d+$/.test(value)) {
            value = toInt(value);
          } else {
            value = mom.localeData().monthsParse(value);
            if (!isNumber(value)) {
              return mom;
            }
          }
        }
        var month = value, date = mom.date();
        date = date < 29 ? date : Math.min(date, daysInMonth(mom.year(), month));
        void (mom._isUTC ? mom._d.setUTCMonth(month, date) : mom._d.setMonth(month, date));
        return mom;
      }
      function getSetMonth(value) {
        if (value != null) {
          setMonth(this, value);
          hooks.updateOffset(this, true);
          return this;
        } else {
          return get$2(this, "Month");
        }
      }
      function getDaysInMonth() {
        return daysInMonth(this.year(), this.month());
      }
      function monthsShortRegex(isStrict) {
        if (this._monthsParseExact) {
          if (!hasOwnProp(this, "_monthsRegex")) {
            computeMonthsParse.call(this);
          }
          if (isStrict) {
            return this._monthsShortStrictRegex;
          } else {
            return this._monthsShortRegex;
          }
        } else {
          if (!hasOwnProp(this, "_monthsShortRegex")) {
            this._monthsShortRegex = defaultMonthsShortRegex;
          }
          return this._monthsShortStrictRegex && isStrict ? this._monthsShortStrictRegex : this._monthsShortRegex;
        }
      }
      function monthsRegex(isStrict) {
        if (this._monthsParseExact) {
          if (!hasOwnProp(this, "_monthsRegex")) {
            computeMonthsParse.call(this);
          }
          if (isStrict) {
            return this._monthsStrictRegex;
          } else {
            return this._monthsRegex;
          }
        } else {
          if (!hasOwnProp(this, "_monthsRegex")) {
            this._monthsRegex = defaultMonthsRegex;
          }
          return this._monthsStrictRegex && isStrict ? this._monthsStrictRegex : this._monthsRegex;
        }
      }
      function computeMonthsParse() {
        function cmpLenRev(a, b) {
          return b.length - a.length;
        }
        var shortPieces = [], longPieces = [], mixedPieces = [], i, mom, shortP, longP;
        for (i = 0; i < 12; i++) {
          mom = createUTC([2e3, i]);
          shortP = regexEscape(this.monthsShort(mom, ""));
          longP = regexEscape(this.months(mom, ""));
          shortPieces.push(shortP);
          longPieces.push(longP);
          mixedPieces.push(longP);
          mixedPieces.push(shortP);
        }
        shortPieces.sort(cmpLenRev);
        longPieces.sort(cmpLenRev);
        mixedPieces.sort(cmpLenRev);
        this._monthsRegex = new RegExp("^(" + mixedPieces.join("|") + ")", "i");
        this._monthsShortRegex = this._monthsRegex;
        this._monthsStrictRegex = new RegExp(
          "^(" + longPieces.join("|") + ")",
          "i"
        );
        this._monthsShortStrictRegex = new RegExp(
          "^(" + shortPieces.join("|") + ")",
          "i"
        );
      }
      addFormatToken("d", 0, "do", "day");
      addFormatToken("dd", 0, 0, function(format2) {
        return this.localeData().weekdaysMin(this, format2);
      });
      addFormatToken("ddd", 0, 0, function(format2) {
        return this.localeData().weekdaysShort(this, format2);
      });
      addFormatToken("dddd", 0, 0, function(format2) {
        return this.localeData().weekdays(this, format2);
      });
      addFormatToken("e", 0, 0, "weekday");
      addFormatToken("E", 0, 0, "isoWeekday");
      addFormatToken("eHHmm", 0, 0, function() {
        return "" + this.weekday() + zeroFill(this.hours(), 2) + zeroFill(this.minutes(), 2);
      });
      addRegexToken("d", match1to2);
      addRegexToken("e", match1to2);
      addRegexToken("E", match1to2);
      addRegexToken("eHHmm", match5to6);
      addRegexToken("dd", function(isStrict, locale2) {
        return locale2.weekdaysMinRegex(isStrict);
      });
      addRegexToken("ddd", function(isStrict, locale2) {
        return locale2.weekdaysShortRegex(isStrict);
      });
      addRegexToken("dddd", function(isStrict, locale2) {
        return locale2.weekdaysRegex(isStrict);
      });
      addWeekParseToken(["dd", "ddd", "dddd"], function(input, week, config, token2) {
        var weekday = config._locale.weekdaysParse(input, token2, config._strict);
        if (weekday != null) {
          week.d = weekday;
        } else {
          getParsingFlags(config).invalidWeekday = input;
        }
      });
      addWeekParseToken(["d", "e", "E"], function(input, week, config, token2) {
        week[token2] = toInt(input);
      });
      addWeekParseToken("eHHmm", function(input, week, config) {
        var weekdayEnd = input.length - 4;
        week.e = toInt(input.substr(0, weekdayEnd));
        config._a[HOUR] = toInt(input.substr(weekdayEnd, 2));
        config._a[MINUTE] = toInt(input.substr(weekdayEnd + 2));
      });
      function parseWeekday(input, locale2) {
        if (typeof input !== "string") {
          return input;
        }
        if (!isNaN(input)) {
          return parseInt(input, 10);
        }
        input = locale2.weekdaysParse(input);
        if (typeof input === "number") {
          return input;
        }
        return null;
      }
      function parseIsoWeekday(input, locale2) {
        if (typeof input === "string") {
          return locale2.weekdaysParse(input) % 7 || 7;
        }
        return isNaN(input) ? null : input;
      }
      function shiftWeekdays(ws, n) {
        return ws.slice(n, 7).concat(ws.slice(0, n));
      }
      var defaultLocaleWeekdays = "Sunday_Monday_Tuesday_Wednesday_Thursday_Friday_Saturday".split("_"), defaultLocaleWeekdaysShort = "Sun_Mon_Tue_Wed_Thu_Fri_Sat".split("_"), defaultLocaleWeekdaysMin = "Su_Mo_Tu_We_Th_Fr_Sa".split("_"), defaultWeekdaysRegex = matchWord, defaultWeekdaysShortRegex = matchWord, defaultWeekdaysMinRegex = matchWord, weekdaysParseProperties = [
        "weekdaysParse",
        "fullWeekdaysParse",
        "shortWeekdaysParse",
        "minWeekdaysParse",
        "weekdaysRegex",
        "weekdaysShortRegex",
        "weekdaysMinRegex",
        "weekdaysStrictRegex",
        "weekdaysShortStrictRegex",
        "weekdaysMinStrictRegex"
      ];
      function clearWeekdaysParseCache(locale2, config) {
        var i, prop;
        for (i = 0; i < weekdaysParseProperties.length; i++) {
          prop = weekdaysParseProperties[i];
          if (!hasOwnProp(config, prop)) {
            delete locale2["_" + prop];
          }
        }
      }
      function localeWeekdays(m, format2) {
        var weekdays = isArray(this._weekdays) ? this._weekdays : this._weekdays[m && m !== true && this._weekdays.isFormat.test(format2) ? "format" : "standalone"];
        return m === true ? shiftWeekdays(weekdays, this._week.dow) : m ? weekdays[m.day()] : weekdays;
      }
      function localeWeekdaysShort(m) {
        return m === true ? shiftWeekdays(this._weekdaysShort, this._week.dow) : m ? this._weekdaysShort[m.day()] : this._weekdaysShort;
      }
      function localeWeekdaysMin(m) {
        return m === true ? shiftWeekdays(this._weekdaysMin, this._week.dow) : m ? this._weekdaysMin[m.day()] : this._weekdaysMin;
      }
      function handleStrictParse(weekdayName, format2, strict) {
        var i, ii, mom, llc = weekdayName.toLocaleLowerCase();
        if (!this._weekdaysParse) {
          this._weekdaysParse = [];
          this._shortWeekdaysParse = [];
          this._minWeekdaysParse = [];
          for (i = 0; i < 7; ++i) {
            mom = createUTC([2e3, 1]).day(i);
            this._minWeekdaysParse[i] = this.weekdaysMin(
              mom,
              ""
            ).toLocaleLowerCase();
            this._shortWeekdaysParse[i] = this.weekdaysShort(
              mom,
              ""
            ).toLocaleLowerCase();
            this._weekdaysParse[i] = this.weekdays(mom, "").toLocaleLowerCase();
          }
        }
        if (strict) {
          if (format2 === "dddd") {
            ii = indexOf.call(this._weekdaysParse, llc);
            return ii !== -1 ? ii : null;
          } else if (format2 === "ddd") {
            ii = indexOf.call(this._shortWeekdaysParse, llc);
            return ii !== -1 ? ii : null;
          } else {
            ii = indexOf.call(this._minWeekdaysParse, llc);
            return ii !== -1 ? ii : null;
          }
        } else {
          if (format2 === "dddd") {
            ii = indexOf.call(this._weekdaysParse, llc);
            if (ii !== -1) {
              return ii;
            }
            ii = indexOf.call(this._shortWeekdaysParse, llc);
            if (ii !== -1) {
              return ii;
            }
            ii = indexOf.call(this._minWeekdaysParse, llc);
            return ii !== -1 ? ii : null;
          } else if (format2 === "ddd") {
            ii = indexOf.call(this._shortWeekdaysParse, llc);
            if (ii !== -1) {
              return ii;
            }
            ii = indexOf.call(this._weekdaysParse, llc);
            if (ii !== -1) {
              return ii;
            }
            ii = indexOf.call(this._minWeekdaysParse, llc);
            return ii !== -1 ? ii : null;
          } else {
            ii = indexOf.call(this._minWeekdaysParse, llc);
            if (ii !== -1) {
              return ii;
            }
            ii = indexOf.call(this._weekdaysParse, llc);
            if (ii !== -1) {
              return ii;
            }
            ii = indexOf.call(this._shortWeekdaysParse, llc);
            return ii !== -1 ? ii : null;
          }
        }
      }
      function localeWeekdaysParse(weekdayName, format2, strict) {
        var i, mom, regex;
        if (this._weekdaysParseExact) {
          return handleStrictParse.call(this, weekdayName, format2, strict);
        }
        if (!this._weekdaysParse) {
          this._weekdaysParse = [];
          this._minWeekdaysParse = [];
          this._shortWeekdaysParse = [];
          this._fullWeekdaysParse = [];
        }
        for (i = 0; i < 7; i++) {
          mom = createUTC([2e3, 1]).day(i);
          if (strict && !this._fullWeekdaysParse[i]) {
            this._fullWeekdaysParse[i] = new RegExp(
              "^" + this.weekdays(mom, "").replace(".", "\\.?") + "$",
              "i"
            );
            this._shortWeekdaysParse[i] = new RegExp(
              "^" + this.weekdaysShort(mom, "").replace(".", "\\.?") + "$",
              "i"
            );
            this._minWeekdaysParse[i] = new RegExp(
              "^" + this.weekdaysMin(mom, "").replace(".", "\\.?") + "$",
              "i"
            );
          }
          if (!this._weekdaysParse[i]) {
            regex = "^" + this.weekdays(mom, "") + "|^" + this.weekdaysShort(mom, "") + "|^" + this.weekdaysMin(mom, "");
            this._weekdaysParse[i] = new RegExp(regex.replace(".", ""), "i");
          }
          if (strict && format2 === "dddd" && this._fullWeekdaysParse[i].test(weekdayName)) {
            return i;
          } else if (strict && format2 === "ddd" && this._shortWeekdaysParse[i].test(weekdayName)) {
            return i;
          } else if (strict && format2 === "dd" && this._minWeekdaysParse[i].test(weekdayName)) {
            return i;
          } else if (!strict && this._weekdaysParse[i].test(weekdayName)) {
            return i;
          }
        }
      }
      function getSetDayOfWeek(input) {
        if (!this.isValid()) {
          return input != null ? this : NaN;
        }
        var day = get$2(this, "Day");
        if (input != null) {
          input = parseWeekday(input, this.localeData());
          return this.add(input - day, "d");
        } else {
          return day;
        }
      }
      function getSetLocaleDayOfWeek(input) {
        if (!this.isValid()) {
          return input != null ? this : NaN;
        }
        var weekday = (this.day() + 7 - this.localeData()._week.dow) % 7;
        return input == null ? weekday : this.add(input - weekday, "d");
      }
      function getSetISODayOfWeek(input) {
        if (!this.isValid()) {
          return input != null ? this : NaN;
        }
        if (input != null) {
          var weekday = parseIsoWeekday(input, this.localeData());
          return this.day(this.day() % 7 ? weekday : weekday - 7);
        } else {
          return this.day() || 7;
        }
      }
      function weekdaysRegex(isStrict) {
        if (this._weekdaysParseExact) {
          if (!hasOwnProp(this, "_weekdaysRegex")) {
            computeWeekdaysParse.call(this);
          }
          if (isStrict) {
            return this._weekdaysStrictRegex;
          } else {
            return this._weekdaysRegex;
          }
        } else {
          if (!hasOwnProp(this, "_weekdaysRegex")) {
            this._weekdaysRegex = defaultWeekdaysRegex;
          }
          return this._weekdaysStrictRegex && isStrict ? this._weekdaysStrictRegex : this._weekdaysRegex;
        }
      }
      function weekdaysShortRegex(isStrict) {
        if (this._weekdaysParseExact) {
          if (!hasOwnProp(this, "_weekdaysRegex")) {
            computeWeekdaysParse.call(this);
          }
          if (isStrict) {
            return this._weekdaysShortStrictRegex;
          } else {
            return this._weekdaysShortRegex;
          }
        } else {
          if (!hasOwnProp(this, "_weekdaysShortRegex")) {
            this._weekdaysShortRegex = defaultWeekdaysShortRegex;
          }
          return this._weekdaysShortStrictRegex && isStrict ? this._weekdaysShortStrictRegex : this._weekdaysShortRegex;
        }
      }
      function weekdaysMinRegex(isStrict) {
        if (this._weekdaysParseExact) {
          if (!hasOwnProp(this, "_weekdaysRegex")) {
            computeWeekdaysParse.call(this);
          }
          if (isStrict) {
            return this._weekdaysMinStrictRegex;
          } else {
            return this._weekdaysMinRegex;
          }
        } else {
          if (!hasOwnProp(this, "_weekdaysMinRegex")) {
            this._weekdaysMinRegex = defaultWeekdaysMinRegex;
          }
          return this._weekdaysMinStrictRegex && isStrict ? this._weekdaysMinStrictRegex : this._weekdaysMinRegex;
        }
      }
      function computeWeekdaysParse() {
        function cmpLenRev(a, b) {
          return b.length - a.length;
        }
        var minPieces = [], shortPieces = [], longPieces = [], mixedPieces = [], i, mom, minp, shortp, longp;
        for (i = 0; i < 7; i++) {
          mom = createUTC([2e3, 1]).day(i);
          minp = regexEscape(this.weekdaysMin(mom, ""));
          shortp = regexEscape(this.weekdaysShort(mom, ""));
          longp = regexEscape(this.weekdays(mom, ""));
          minPieces.push(minp);
          shortPieces.push(shortp);
          longPieces.push(longp);
          mixedPieces.push(minp);
          mixedPieces.push(shortp);
          mixedPieces.push(longp);
        }
        minPieces.sort(cmpLenRev);
        shortPieces.sort(cmpLenRev);
        longPieces.sort(cmpLenRev);
        mixedPieces.sort(cmpLenRev);
        this._weekdaysRegex = new RegExp("^(" + mixedPieces.join("|") + ")", "i");
        this._weekdaysShortRegex = this._weekdaysRegex;
        this._weekdaysMinRegex = this._weekdaysRegex;
        this._weekdaysStrictRegex = new RegExp(
          "^(" + longPieces.join("|") + ")",
          "i"
        );
        this._weekdaysShortStrictRegex = new RegExp(
          "^(" + shortPieces.join("|") + ")",
          "i"
        );
        this._weekdaysMinStrictRegex = new RegExp(
          "^(" + minPieces.join("|") + ")",
          "i"
        );
      }
      function set(config) {
        var prop, i;
        clearMonthsParseCache(this, config);
        clearWeekdaysParseCache(this, config);
        for (i in config) {
          if (hasOwnProp(config, i)) {
            prop = config[i];
            if (isFunction(prop)) {
              this[i] = prop;
            } else {
              this["_" + i] = prop;
            }
          }
        }
        this._config = config;
        this._dayOfMonthOrdinalParseLenient = new RegExp(
          (this._dayOfMonthOrdinalParse.source || this._ordinalParse.source) + "|" + /\d{1,2}/.source
        );
      }
      function mergeConfigs(parentConfig, childConfig) {
        var res = extend({}, parentConfig), prop;
        for (prop in childConfig) {
          if (hasOwnProp(childConfig, prop)) {
            if (isObject2(parentConfig[prop]) && isObject2(childConfig[prop])) {
              res[prop] = {};
              extend(res[prop], parentConfig[prop]);
              extend(res[prop], childConfig[prop]);
            } else if (childConfig[prop] != null) {
              res[prop] = childConfig[prop];
            } else {
              delete res[prop];
            }
          }
        }
        for (prop in parentConfig) {
          if (hasOwnProp(parentConfig, prop) && !hasOwnProp(childConfig, prop) && isObject2(parentConfig[prop])) {
            res[prop] = extend({}, res[prop]);
          }
        }
        return res;
      }
      function Locale(config) {
        if (config != null) {
          this.set(config);
        }
      }
      var keys;
      if (Object.keys) {
        keys = Object.keys;
      } else {
        keys = function(obj) {
          var i, res = [];
          for (i in obj) {
            if (hasOwnProp(obj, i)) {
              res.push(i);
            }
          }
          return res;
        };
      }
      var defaultCalendar = {
        sameDay: "[Today at] LT",
        nextDay: "[Tomorrow at] LT",
        nextWeek: "dddd [at] LT",
        lastDay: "[Yesterday at] LT",
        lastWeek: "[Last] dddd [at] LT",
        sameElse: "L"
      };
      function calendar$1(key, mom, now2) {
        var output = this._calendar[key] || this._calendar["sameElse"];
        return isFunction(output) ? output.call(mom, now2) : output;
      }
      var defaultLongDateFormat = {
        LTS: "h:mm:ss A",
        LT: "h:mm A",
        L: "MM/DD/YYYY",
        LL: "MMMM D, YYYY",
        LLL: "MMMM D, YYYY h:mm A",
        LLLL: "dddd, MMMM D, YYYY h:mm A"
      };
      function longDateFormat(key) {
        var format2 = this._longDateFormat[key], formatUpper = this._longDateFormat[key.toUpperCase()], formatCache = this._longDateFormatCache;
        if (format2 || !formatUpper) {
          return format2;
        }
        if (formatCache && formatCache[key] && formatCache[key].formatUpper === formatUpper) {
          return formatCache[key].format;
        }
        format2 = formatUpper.match(formattingTokens).map(function(tok) {
          if (tok === "MMMM" || tok === "MM" || tok === "DD" || tok === "dddd") {
            return tok.slice(1);
          }
          return tok;
        }).join("");
        if (!formatCache) {
          formatCache = this._longDateFormatCache = {};
        }
        formatCache[key] = {
          formatUpper,
          format: format2
        };
        return format2;
      }
      var defaultInvalidDate = "Invalid date";
      function invalidDate() {
        return this._invalidDate;
      }
      var defaultOrdinal = "%d", defaultDayOfMonthOrdinalParse = /\d{1,2}/;
      function ordinal(number) {
        return this._ordinal.replace("%d", number);
      }
      var defaultRelativeTime = {
        future: "in %s",
        past: "%s ago",
        s: "a few seconds",
        ss: "%d seconds",
        m: "a minute",
        mm: "%d minutes",
        h: "an hour",
        hh: "%d hours",
        d: "a day",
        dd: "%d days",
        w: "a week",
        ww: "%d weeks",
        M: "a month",
        MM: "%d months",
        y: "a year",
        yy: "%d years"
      };
      function relativeTimeWithoutPostformat(number, withoutSuffix, string, isFuture) {
        var output = this._relativeTime[string];
        return isFunction(output) ? output(number, withoutSuffix, string, isFuture) : output.replace(/%d/i, number);
      }
      function relativeTime$1(number, withoutSuffix, string, isFuture) {
        return this.postformat(
          relativeTimeWithoutPostformat.call(
            this,
            number,
            withoutSuffix,
            string,
            isFuture
          )
        );
      }
      function pastFutureWithoutPostformat(diff2, output) {
        var format2 = this._relativeTime[diff2 > 0 ? "future" : "past"];
        return isFunction(format2) ? format2(output) : format2.replace(/%s/i, output);
      }
      function pastFuture(diff2, output) {
        return this.postformat(
          pastFutureWithoutPostformat.call(this, diff2, output)
        );
      }
      function createDate(y, m, d, h, M, s, ms) {
        var date;
        if (y < 100 && y >= 0) {
          date = new Date(y + 400, m, d, h, M, s, ms);
          if (isFinite(date.getFullYear())) {
            date.setFullYear(y);
          }
        } else {
          date = new Date(y, m, d, h, M, s, ms);
        }
        return date;
      }
      function createUTCDate(y) {
        var date, args;
        if (y < 100 && y >= 0) {
          args = Array.prototype.slice.call(arguments);
          args[0] = y + 400;
          date = new Date(Date.UTC.apply(null, args));
          if (isFinite(date.getUTCFullYear())) {
            date.setUTCFullYear(y);
          }
        } else {
          date = new Date(Date.UTC.apply(null, arguments));
        }
        return date;
      }
      function firstWeekOffset(year, dow, doy) {
        var fwd = 7 + dow - doy, fwdlw = (7 + createUTCDate(year, 0, fwd).getUTCDay() - dow) % 7;
        return -fwdlw + fwd - 1;
      }
      function dayOfYearFromWeeks(year, week, weekday, dow, doy) {
        var localWeekday = (7 + weekday - dow) % 7, weekOffset = firstWeekOffset(year, dow, doy), dayOfYear = 1 + 7 * (week - 1) + localWeekday + weekOffset, resYear, resDayOfYear;
        if (dayOfYear <= 0) {
          resYear = year - 1;
          resDayOfYear = daysInYear(resYear) + dayOfYear;
        } else if (dayOfYear > daysInYear(year)) {
          resYear = year + 1;
          resDayOfYear = dayOfYear - daysInYear(year);
        } else {
          resYear = year;
          resDayOfYear = dayOfYear;
        }
        return {
          year: resYear,
          dayOfYear: resDayOfYear
        };
      }
      function weekOfYearFromDayOfYear(year, dayOfYear, dow, doy) {
        var weekOffset = firstWeekOffset(year, dow, doy), week = Math.floor((dayOfYear - weekOffset - 1) / 7) + 1, resWeek, resYear;
        if (week < 1) {
          resYear = year - 1;
          resWeek = week + weeksInYear(resYear, dow, doy);
        } else if (week > weeksInYear(year, dow, doy)) {
          resWeek = week - weeksInYear(year, dow, doy);
          resYear = year + 1;
        } else {
          resYear = year;
          resWeek = week;
        }
        return {
          week: resWeek,
          year: resYear
        };
      }
      function weekOfYear(mom, dow, doy) {
        return weekOfYearFromDayOfYear(mom.year(), mom.dayOfYear(), dow, doy);
      }
      function weekOfYearFromDate(year, month, date, dow, doy) {
        var dayOfYear = Math.round(
          (createUTCDate(year, month, date) - createUTCDate(year, 0, 1)) / 864e5
        ) + 1;
        return weekOfYearFromDayOfYear(year, dayOfYear, dow, doy);
      }
      function weeksInYear(year, dow, doy) {
        var weekOffset = firstWeekOffset(year, dow, doy), weekOffsetNext = firstWeekOffset(year + 1, dow, doy);
        return (daysInYear(year) - weekOffset + weekOffsetNext) / 7;
      }
      addFormatToken("w", ["ww", 2], "wo", "week");
      addFormatToken("W", ["WW", 2], "Wo", "isoWeek");
      addRegexToken("w", match1to2, match1to2NoLeadingZero);
      addRegexToken("ww", match1to2, match2);
      addRegexToken("W", match1to2, match1to2NoLeadingZero);
      addRegexToken("WW", match1to2, match2);
      addWeekParseToken(
        ["w", "ww", "W", "WW"],
        function(input, week, config, token2) {
          week[token2.substr(0, 1)] = toInt(input);
        }
      );
      function localeWeek(mom) {
        return weekOfYear(mom, this._week.dow, this._week.doy).week;
      }
      var defaultLocaleWeek = {
        dow: 0,
        // Sunday is the first day of the week.
        doy: 6
        // The week that contains Jan 6th is the first week of the year.
      };
      function localeFirstDayOfWeek() {
        return this._week.dow;
      }
      function localeFirstDayOfYear() {
        return this._week.doy;
      }
      function getSetWeek(input) {
        var week = this.localeData().week(this);
        return input == null ? week : this.add((input - week) * 7, "d");
      }
      function getSetISOWeek(input) {
        var week = weekOfYear(this, 1, 4).week;
        return input == null ? week : this.add((input - week) * 7, "d");
      }
      function hFormat() {
        return this.hours() % 12 || 12;
      }
      function kFormat() {
        return this.hours() || 24;
      }
      addFormatToken("H", ["HH", 2], 0, "hour");
      addFormatToken("h", ["hh", 2], 0, hFormat);
      addFormatToken("k", ["kk", 2], 0, kFormat);
      addFormatToken("hmm", 0, 0, function() {
        return "" + hFormat.apply(this) + zeroFill(this.minutes(), 2);
      });
      addFormatToken("hmmss", 0, 0, function() {
        return "" + hFormat.apply(this) + zeroFill(this.minutes(), 2) + zeroFill(this.seconds(), 2);
      });
      addFormatToken("Hmm", 0, 0, function() {
        return "" + this.hours() + zeroFill(this.minutes(), 2);
      });
      addFormatToken("Hmmss", 0, 0, function() {
        return "" + this.hours() + zeroFill(this.minutes(), 2) + zeroFill(this.seconds(), 2);
      });
      function meridiem(token2, lowercase) {
        addFormatToken(token2, 0, 0, function() {
          return this.localeData().meridiem(
            this.hours(),
            this.minutes(),
            lowercase
          );
        });
      }
      meridiem("a", true);
      meridiem("A", false);
      function matchMeridiem(isStrict, locale2) {
        return locale2._meridiemParse;
      }
      addRegexToken("a", matchMeridiem);
      addRegexToken("A", matchMeridiem);
      addRegexToken("H", match1to2, match1to2HasZero);
      addRegexToken("h", match1to2, match1to2NoLeadingZero);
      addRegexToken("k", match1to2, match1to2NoLeadingZero);
      addRegexToken("HH", match1to2, match2);
      addRegexToken("hh", match1to2, match2);
      addRegexToken("kk", match1to2, match2);
      addRegexToken("hmm", match3to4);
      addRegexToken("hmmss", match5to6);
      addRegexToken("Hmm", match3to4);
      addRegexToken("Hmmss", match5to6);
      addParseToken(["H", "HH"], HOUR);
      addParseToken(["k", "kk"], function(input, array, config) {
        var kInput = toInt(input);
        array[HOUR] = kInput === 24 ? 0 : kInput;
      });
      addParseToken(["a", "A"], function(input, array, config) {
        config._isPm = config._locale.isPM(input);
        config._meridiem = input;
      });
      addParseToken(["h", "hh"], function(input, array, config) {
        array[HOUR] = toInt(input);
        getParsingFlags(config).bigHour = true;
      });
      addParseToken("hmm", function(input, array, config) {
        var pos = input.length - 2;
        array[HOUR] = toInt(input.substr(0, pos));
        array[MINUTE] = toInt(input.substr(pos));
        getParsingFlags(config).bigHour = true;
      });
      addParseToken("hmmss", function(input, array, config) {
        var pos1 = input.length - 4, pos2 = input.length - 2;
        array[HOUR] = toInt(input.substr(0, pos1));
        array[MINUTE] = toInt(input.substr(pos1, 2));
        array[SECOND] = toInt(input.substr(pos2));
        getParsingFlags(config).bigHour = true;
      });
      addParseToken("Hmm", function(input, array, config) {
        var pos = input.length - 2;
        array[HOUR] = toInt(input.substr(0, pos));
        array[MINUTE] = toInt(input.substr(pos));
      });
      addParseToken("Hmmss", function(input, array, config) {
        var pos1 = input.length - 4, pos2 = input.length - 2;
        array[HOUR] = toInt(input.substr(0, pos1));
        array[MINUTE] = toInt(input.substr(pos1, 2));
        array[SECOND] = toInt(input.substr(pos2));
      });
      function localeIsPM(input) {
        return (input + "").toLowerCase().charAt(0) === "p";
      }
      var defaultLocaleMeridiemParse = /[ap]\.?m?\.?/i, getSetHour = makeGetSet("Hours", true);
      function localeMeridiem(hours2, minutes2, isLower) {
        if (hours2 > 11) {
          return isLower ? "pm" : "PM";
        } else {
          return isLower ? "am" : "AM";
        }
      }
      var baseConfig = {
        calendar: defaultCalendar,
        longDateFormat: defaultLongDateFormat,
        invalidDate: defaultInvalidDate,
        ordinal: defaultOrdinal,
        dayOfMonthOrdinalParse: defaultDayOfMonthOrdinalParse,
        relativeTime: defaultRelativeTime,
        months: defaultLocaleMonths,
        monthsShort: defaultLocaleMonthsShort,
        week: defaultLocaleWeek,
        weekdays: defaultLocaleWeekdays,
        weekdaysMin: defaultLocaleWeekdaysMin,
        weekdaysShort: defaultLocaleWeekdaysShort,
        meridiemParse: defaultLocaleMeridiemParse
      };
      var locales = {}, localeFamilies = {}, globalLocale;
      function commonPrefix(arr1, arr2) {
        var i, minl = Math.min(arr1.length, arr2.length);
        for (i = 0; i < minl; i += 1) {
          if (arr1[i] !== arr2[i]) {
            return i;
          }
        }
        return minl;
      }
      function normalizeLocale(key) {
        return key ? key.toLowerCase().replace("_", "-") : key;
      }
      function chooseLocale(names) {
        var i = 0, j, next, locale2, split;
        while (i < names.length) {
          split = normalizeLocale(names[i]).split("-");
          j = split.length;
          next = normalizeLocale(names[i + 1]);
          next = next ? next.split("-") : null;
          while (j > 0) {
            locale2 = loadLocale(split.slice(0, j).join("-"));
            if (locale2) {
              return locale2;
            }
            if (next && next.length >= j && commonPrefix(split, next) >= j - 1) {
              break;
            }
            j--;
          }
          i++;
        }
        return globalLocale;
      }
      function isLocaleNameSane(name) {
        return typeof name === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name);
      }
      function loadLocale(name) {
        var oldLocale = null, aliasedRequire, normalizedName;
        if (hasOwnProp(locales, name)) {
          return locales[name];
        }
        normalizedName = normalizeLocale(name);
        if (hasOwnProp(locales, normalizedName)) {
          return locales[normalizedName];
        }
        if (typeof module2 !== "undefined" && module2 && module2.exports && isLocaleNameSane(normalizedName)) {
          try {
            oldLocale = globalLocale._abbr;
            aliasedRequire = require;
            aliasedRequire("./locale/" + normalizedName);
            getSetGlobalLocale(oldLocale);
          } catch (e) {
            locales[normalizedName] = null;
          }
        }
        if (hasOwnProp(locales, normalizedName)) {
          return locales[normalizedName];
        }
      }
      function getSetGlobalLocale(key, values) {
        var data;
        if (key) {
          if (isUndefined(values)) {
            data = getLocale(key);
          } else {
            data = defineLocale(key, values);
          }
          if (data) {
            globalLocale = data;
          } else {
            if (typeof console !== "undefined" && console.warn) {
              console.warn(
                "Locale " + key + " not found. Did you forget to load it?"
              );
            }
          }
        }
        return globalLocale._abbr;
      }
      function defineLocale(name, config) {
        if (config !== null) {
          var locale2, parentConfig = baseConfig;
          config.abbr = name;
          if (locales[name] != null) {
            deprecateSimple(
              "defineLocaleOverride",
              "use moment.updateLocale(localeName, config) to change an existing locale. moment.defineLocale(localeName, config) should only be used for creating a new locale See http://momentjs.com/guides/#/warnings/define-locale/ for more info."
            );
            parentConfig = locales[name]._config;
          } else if (config.parentLocale != null) {
            if (locales[config.parentLocale] != null) {
              parentConfig = locales[config.parentLocale]._config;
            } else {
              locale2 = loadLocale(config.parentLocale);
              if (locale2 != null) {
                parentConfig = locale2._config;
              } else {
                if (!localeFamilies[config.parentLocale]) {
                  localeFamilies[config.parentLocale] = [];
                }
                localeFamilies[config.parentLocale].push({
                  name,
                  config
                });
                return null;
              }
            }
          }
          locales[name] = new Locale(mergeConfigs(parentConfig, config));
          if (localeFamilies[name]) {
            localeFamilies[name].forEach(function(x) {
              defineLocale(x.name, x.config);
            });
          }
          getSetGlobalLocale(name);
          return locales[name];
        } else {
          delete locales[name];
          return null;
        }
      }
      function updateLocale(name, config) {
        var locale2, tmpLocale = loadLocale(name), parentConfig = baseConfig;
        if (tmpLocale != null) {
          name = tmpLocale._abbr;
        }
        if (config != null) {
          if (locales[name] != null && locales[name].parentLocale != null) {
            locales[name].set(mergeConfigs(locales[name]._config, config));
          } else {
            if (tmpLocale != null) {
              parentConfig = tmpLocale._config;
            }
            config = mergeConfigs(parentConfig, config);
            if (tmpLocale == null) {
              config.abbr = name;
            }
            locale2 = new Locale(config);
            locale2.parentLocale = locales[name];
            locales[name] = locale2;
          }
          getSetGlobalLocale(name);
        } else {
          if (locales[name] != null) {
            if (locales[name].parentLocale != null) {
              locales[name] = locales[name].parentLocale;
              if (name === getSetGlobalLocale()) {
                getSetGlobalLocale(name);
              }
            } else if (locales[name] != null) {
              delete locales[name];
            }
          }
        }
        return locales[name];
      }
      function getLocale(key) {
        var locale2;
        if (key && key._locale && key._locale._abbr) {
          key = key._locale._abbr;
        }
        if (!key) {
          return globalLocale;
        }
        if (!isArray(key)) {
          locale2 = loadLocale(key);
          if (locale2) {
            return locale2;
          }
          key = [key];
        }
        return chooseLocale(key);
      }
      function listLocales() {
        return keys(locales);
      }
      function checkOverflow(m) {
        var overflow, a = m._a;
        if (a && getParsingFlags(m).overflow === -2) {
          overflow = a[MONTH] < 0 || a[MONTH] > 11 ? MONTH : a[DATE] < 1 || a[DATE] > daysInMonth(a[YEAR], a[MONTH]) ? DATE : a[HOUR] < 0 || a[HOUR] > 24 || a[HOUR] === 24 && (a[MINUTE] !== 0 || a[SECOND] !== 0 || a[MILLISECOND] !== 0) ? HOUR : a[MINUTE] < 0 || a[MINUTE] > 59 ? MINUTE : a[SECOND] < 0 || a[SECOND] > 59 ? SECOND : a[MILLISECOND] < 0 || a[MILLISECOND] > 999 ? MILLISECOND : -1;
          if (getParsingFlags(m)._overflowDayOfYear && (overflow < YEAR || overflow > DATE)) {
            overflow = DATE;
          }
          if (getParsingFlags(m)._overflowWeeks && overflow === -1) {
            overflow = WEEK;
          }
          if (getParsingFlags(m)._overflowWeekday && overflow === -1) {
            overflow = WEEKDAY;
          }
          getParsingFlags(m).overflow = overflow;
        }
        return m;
      }
      var extendedIsoRegex = /^\s*((?:[+-]\d{6}|\d{4})-(?:\d\d-\d\d|W\d\d-\d|W\d\d|\d\d\d|\d\d))(?:(T| )(\d\d(?::\d\d(?::\d\d(?:[.,]\d+)?)?)?)([+-]\d\d(?::?\d\d)?|\s*Z)?)?$/, basicIsoRegex = /^\s*((?:[+-]\d{6}|\d{4})(?:\d\d\d\d|W\d\d\d|W\d\d|\d\d\d|\d\d|))(?:(T| )(\d\d(?:\d\d(?:\d\d(?:[.,]\d+)?)?)?)([+-]\d\d(?::?\d\d)?|\s*Z)?)?$/, tzRegex = /Z|[+-]\d\d(?::?\d\d)?/, isoDates = [
        ["YYYYYY-MM-DD", /[+-]\d{6}-\d\d-\d\d/],
        ["YYYY-MM-DD", /\d{4}-\d\d-\d\d/],
        ["GGGG-[W]WW-E", /\d{4}-W\d\d-\d/],
        ["GGGG-[W]WW", /\d{4}-W\d\d/, false],
        ["YYYY-DDD", /\d{4}-\d{3}/],
        ["YYYY-MM", /\d{4}-\d\d/, false],
        ["YYYYYYMMDD", /[+-]\d{10}/],
        ["YYYYMMDD", /\d{8}/],
        ["GGGG[W]WWE", /\d{4}W\d{3}/],
        ["GGGG[W]WW", /\d{4}W\d{2}/, false],
        ["YYYYDDD", /\d{7}/],
        ["YYYYMM", /\d{6}/, false],
        ["YYYY", /\d{4}/, false]
      ], isoTimes = [
        ["HH:mm:ss.SSSS", /\d\d:\d\d:\d\d\.\d+/],
        ["HH:mm:ss,SSSS", /\d\d:\d\d:\d\d,\d+/],
        ["HH:mm:ss", /\d\d:\d\d:\d\d/],
        ["HH:mm", /\d\d:\d\d/],
        ["HHmmss.SSSS", /\d\d\d\d\d\d\.\d+/],
        ["HHmmss,SSSS", /\d\d\d\d\d\d,\d+/],
        ["HHmmss", /\d\d\d\d\d\d/],
        ["HHmm", /\d\d\d\d/],
        ["HH", /\d\d/]
      ], aspNetJsonRegex = /^\/?Date\((-?\d+)/i, rfc2822 = /^(?:(Mon|Tue|Wed|Thu|Fri|Sat|Sun),?\s)?(\d{1,2})\s(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s(\d{2,4})\s(\d\d):(\d\d)(?::(\d\d))?\s(?:(UT|GMT|[ECMP][SD]T)|([Zz])|([+-]\d{4}))$/, obsOffsets = {
        UT: 0,
        GMT: 0,
        EDT: -4 * 60,
        EST: -5 * 60,
        CDT: -5 * 60,
        CST: -6 * 60,
        MDT: -6 * 60,
        MST: -7 * 60,
        PDT: -7 * 60,
        PST: -8 * 60
      };
      function configFromISO(config) {
        var i, l, string = config._i, match = extendedIsoRegex.exec(string) || basicIsoRegex.exec(string), allowTime, dateFormat, timeFormat, tzFormat, isoDatesLen = isoDates.length, isoTimesLen = isoTimes.length;
        if (match) {
          getParsingFlags(config).iso = true;
          for (i = 0, l = isoDatesLen; i < l; i++) {
            if (isoDates[i][1].exec(match[1])) {
              dateFormat = isoDates[i][0];
              allowTime = isoDates[i][2] !== false;
              break;
            }
          }
          if (dateFormat == null) {
            config._isValid = false;
            return;
          }
          if (match[3]) {
            for (i = 0, l = isoTimesLen; i < l; i++) {
              if (isoTimes[i][1].exec(match[3])) {
                timeFormat = (match[2] || " ") + isoTimes[i][0];
                break;
              }
            }
            if (timeFormat == null) {
              config._isValid = false;
              return;
            }
          }
          if (!allowTime && timeFormat != null) {
            config._isValid = false;
            return;
          }
          if (match[4]) {
            if (tzRegex.exec(match[4])) {
              tzFormat = "Z";
            } else {
              config._isValid = false;
              return;
            }
          }
          config._f = dateFormat + (timeFormat || "") + (tzFormat || "");
          configFromStringAndFormat(config);
        } else {
          config._isValid = false;
        }
      }
      function extractFromRFC2822Strings(yearStr, monthStr, dayStr, hourStr, minuteStr, secondStr) {
        var result = [
          untruncateYear(yearStr),
          defaultLocaleMonthsShort.indexOf(monthStr),
          parseInt(dayStr, 10),
          parseInt(hourStr, 10),
          parseInt(minuteStr, 10)
        ];
        if (secondStr) {
          result.push(parseInt(secondStr, 10));
        }
        return result;
      }
      function untruncateYear(yearStr) {
        var year = parseInt(yearStr, 10);
        if (year <= 49) {
          return 2e3 + year;
        } else if (year <= 999) {
          return 1900 + year;
        }
        return year;
      }
      function preprocessRFC2822(s) {
        return s.replace(/\([^()]*\)|[\n\t]/g, " ").replace(/(\s\s+)/g, " ").replace(/^\s\s*/, "").replace(/\s\s*$/, "");
      }
      function checkWeekday(weekdayStr, parsedInput, config) {
        if (weekdayStr) {
          var weekdayProvided = defaultLocaleWeekdaysShort.indexOf(weekdayStr), weekdayActual = new Date(
            parsedInput[0],
            parsedInput[1],
            parsedInput[2]
          ).getDay();
          if (weekdayProvided !== weekdayActual) {
            getParsingFlags(config).weekdayMismatch = true;
            config._isValid = false;
            return false;
          }
        }
        return true;
      }
      function calculateOffset(obsOffset, militaryOffset, numOffset) {
        if (obsOffset) {
          return obsOffsets[obsOffset];
        } else if (militaryOffset) {
          return 0;
        } else {
          var hm = parseInt(numOffset, 10), m = hm % 100, h = (hm - m) / 100;
          return h * 60 + m;
        }
      }
      function configFromRFC2822(config) {
        var match = rfc2822.exec(preprocessRFC2822(config._i)), parsedArray;
        if (match) {
          parsedArray = extractFromRFC2822Strings(
            match[4],
            match[3],
            match[2],
            match[5],
            match[6],
            match[7]
          );
          if (!checkWeekday(match[1], parsedArray, config)) {
            return;
          }
          config._a = parsedArray;
          config._tzm = calculateOffset(match[8], match[9], match[10]);
          config._d = createUTCDate.apply(null, config._a);
          config._d.setUTCMinutes(config._d.getUTCMinutes() - config._tzm);
          getParsingFlags(config).rfc2822 = true;
        } else {
          config._isValid = false;
        }
      }
      function configFromString(config) {
        var matched = aspNetJsonRegex.exec(config._i);
        if (matched !== null) {
          config._d = /* @__PURE__ */ new Date(+matched[1]);
          return;
        }
        configFromISO(config);
        if (config._isValid === false) {
          delete config._isValid;
        } else {
          return;
        }
        configFromRFC2822(config);
        if (config._isValid === false) {
          delete config._isValid;
        } else {
          return;
        }
        if (config._strict) {
          config._isValid = false;
        } else {
          hooks.createFromInputFallback(config);
        }
      }
      hooks.createFromInputFallback = deprecate(
        "value provided is not in a recognized RFC2822 or ISO format. moment construction falls back to js Date(), which is not reliable across all browsers and versions. Non RFC2822/ISO date formats are discouraged. Please refer to http://momentjs.com/guides/#/warnings/js-date/ for more info.",
        function(config) {
          config._d = /* @__PURE__ */ new Date(config._i + (config._useUTC ? " UTC" : ""));
        }
      );
      function defaults(a, b, c) {
        if (a != null) {
          return a;
        }
        if (b != null) {
          return b;
        }
        return c;
      }
      function currentDateArray(config, now2, forWeek) {
        var hadWeekContext = Object.prototype.hasOwnProperty.call(
          config,
          "_isDefaultDatePartsForWeek"
        ), weekContext = config._isDefaultDatePartsForWeek;
        config._isDefaultDatePartsForWeek = !!forWeek;
        try {
          return hooks._getDefaultDateParts(config, now2, forWeek);
        } finally {
          if (hadWeekContext) {
            config._isDefaultDatePartsForWeek = weekContext;
          } else {
            delete config._isDefaultDatePartsForWeek;
          }
        }
      }
      function currentDateNow(config) {
        var now2 = config._defaultDatePartsNow;
        if (!now2) {
          return hooks.now();
        }
        if (!now2.hasValue) {
          now2.value = hooks.now();
          now2.hasValue = true;
        }
        return now2.value;
      }
      function getDefaultDateParts(config, now2, forWeek) {
        var useWeekDefaults = forWeek || config._isDefaultDatePartsForWeek, nowValue = useWeekDefaults ? createLocal(now2) : new Date(now2);
        if (useWeekDefaults) {
          return [nowValue.year(), nowValue.month(), nowValue.date()];
        }
        if (config._useUTC) {
          return [
            nowValue.getUTCFullYear(),
            nowValue.getUTCMonth(),
            nowValue.getUTCDate()
          ];
        }
        return [nowValue.getFullYear(), nowValue.getMonth(), nowValue.getDate()];
      }
      hooks._getDefaultDateParts = getDefaultDateParts;
      function configFromArray(config) {
        var i, date, input = [], now2, currentDate, expectedWeekday, yearToUse, dateIsDefaulted;
        if (config._d) {
          return;
        }
        if (config._a[YEAR] == null || config._a[MONTH] == null || config._a[DATE] == null) {
          now2 = currentDateNow(config);
          currentDate = currentDateArray(config, now2);
        }
        if (config._w && config._a[DATE] == null && config._a[MONTH] == null) {
          dayOfYearFromWeekInfo(config, currentDateArray(config, now2, true));
        }
        if (config._dayOfYear != null) {
          yearToUse = config._a[YEAR] != null ? config._a[YEAR] : currentDate[YEAR];
          if (config._dayOfYear > daysInYear(yearToUse) || config._dayOfYear === 0) {
            getParsingFlags(config)._overflowDayOfYear = true;
          }
          date = createUTCDate(yearToUse, 0, config._dayOfYear);
          config._a[MONTH] = date.getUTCMonth();
          config._a[DATE] = date.getUTCDate();
        }
        dateIsDefaulted = config._a[YEAR] == null || config._a[MONTH] == null || config._a[DATE] == null;
        for (i = 0; i < 3 && config._a[i] == null; ++i) {
          config._a[i] = input[i] = currentDate[i];
        }
        for (; i < 7; i++) {
          config._a[i] = input[i] = config._a[i] == null ? i === 2 ? 1 : 0 : config._a[i];
        }
        if (config._a[HOUR] === 24 && config._a[MINUTE] === 0 && config._a[SECOND] === 0 && config._a[MILLISECOND] === 0) {
          config._nextDay = true;
          config._a[HOUR] = 0;
        }
        config._d = (config._useUTC ? createUTCDate : createDate).apply(
          null,
          input
        );
        expectedWeekday = config._useUTC ? config._d.getUTCDay() : config._d.getDay();
        if (config._tzm != null) {
          config._d.setUTCMinutes(config._d.getUTCMinutes() - config._tzm);
        }
        if (config._nextDay) {
          config._a[HOUR] = 24;
        }
        if (config._w && typeof config._w.d !== "undefined" && !dateIsDefaulted && config._w.d !== expectedWeekday) {
          getParsingFlags(config).weekdayMismatch = true;
        }
      }
      function dayOfYearFromWeekInfo(config, currentDate) {
        var w, weekYear, week, weekday, dow, doy, temp, weekdayOverflow, curWeek;
        w = config._w;
        if (w.GG != null || w.W != null || w.E != null) {
          dow = 1;
          doy = 4;
          weekYear = defaults(
            w.GG,
            config._a[YEAR],
            weekOfYearFromDate(
              currentDate[YEAR],
              currentDate[MONTH],
              currentDate[DATE],
              1,
              4
            ).year
          );
          week = defaults(w.W, 1);
          weekday = defaults(w.E, 1);
          if (weekday < 1 || weekday > 7) {
            weekdayOverflow = true;
          }
        } else {
          dow = config._locale._week.dow;
          doy = config._locale._week.doy;
          curWeek = weekOfYearFromDate(
            currentDate[YEAR],
            currentDate[MONTH],
            currentDate[DATE],
            dow,
            doy
          );
          weekYear = defaults(w.gg, config._a[YEAR], curWeek.year);
          week = defaults(w.w, curWeek.week);
          if (w.d != null) {
            weekday = w.d;
            if (weekday < 0 || weekday > 6) {
              weekdayOverflow = true;
            }
          } else if (w.e != null) {
            weekday = w.e + dow;
            if (w.e < 0 || w.e > 6) {
              weekdayOverflow = true;
            }
          } else {
            weekday = dow;
          }
        }
        if (week < 1 || week > weeksInYear(weekYear, dow, doy)) {
          getParsingFlags(config)._overflowWeeks = true;
        } else if (weekdayOverflow != null) {
          getParsingFlags(config)._overflowWeekday = true;
        } else {
          temp = dayOfYearFromWeeks(weekYear, week, weekday, dow, doy);
          config._a[YEAR] = temp.year;
          config._dayOfYear = temp.dayOfYear;
        }
      }
      hooks.ISO_8601 = function() {
      };
      hooks.RFC_2822 = function() {
      };
      function configFromStringAndFormat(config) {
        if (config._f === hooks.ISO_8601) {
          configFromISO(config);
          return;
        }
        if (config._f === hooks.RFC_2822) {
          configFromRFC2822(config);
          return;
        }
        config._a = [];
        getParsingFlags(config).empty = true;
        var string = "" + config._i, i, parsedInput, tokens2, token2, skipped, stringLength = string.length, totalParsedInputLength = 0, era, tokenLen;
        tokens2 = expandFormat(config._f, config._locale).match(formattingTokens) || [];
        tokenLen = tokens2.length;
        for (i = 0; i < tokenLen; i++) {
          token2 = tokens2[i];
          parsedInput = (string.match(getParseRegexForToken(token2, config)) || [])[0];
          if (parsedInput) {
            skipped = string.substr(0, string.indexOf(parsedInput));
            if (skipped.length > 0) {
              getParsingFlags(config).unusedInput.push(skipped);
            }
            string = string.slice(
              string.indexOf(parsedInput) + parsedInput.length
            );
            totalParsedInputLength += parsedInput.length;
          }
          if (formatTokenFunctions[token2]) {
            if (parsedInput) {
              getParsingFlags(config).empty = false;
            } else {
              getParsingFlags(config).unusedTokens.push(token2);
            }
            addTimeToArrayFromToken(token2, parsedInput, config);
          } else if (config._strict && !parsedInput) {
            getParsingFlags(config).unusedTokens.push(token2);
          }
        }
        getParsingFlags(config).charsLeftOver = stringLength - totalParsedInputLength;
        if (string.length > 0) {
          getParsingFlags(config).unusedInput.push(string);
        }
        if (config._a[HOUR] <= 12 && getParsingFlags(config).bigHour === true && config._a[HOUR] > 0) {
          getParsingFlags(config).bigHour = void 0;
        }
        getParsingFlags(config).parsedDateParts = config._a.slice(0);
        getParsingFlags(config).meridiem = config._meridiem;
        config._a[HOUR] = meridiemFixWrap(
          config._locale,
          config._a[HOUR],
          config._meridiem
        );
        era = getParsingFlags(config).era;
        if (era !== null) {
          config._a[YEAR] = config._locale.erasConvertYear(era, config._a[YEAR]);
        }
        configFromArray(config);
        checkOverflow(config);
      }
      function meridiemFixWrap(locale2, hour, meridiem2) {
        var isPm;
        if (meridiem2 == null) {
          return hour;
        }
        if (locale2.meridiemHour != null) {
          return locale2.meridiemHour(hour, meridiem2);
        } else if (locale2.isPM != null) {
          isPm = locale2.isPM(meridiem2);
          if (isPm && hour < 12) {
            hour += 12;
          }
          if (!isPm && hour === 12) {
            hour = 0;
          }
          return hour;
        } else {
          return hour;
        }
      }
      function configFromStringAndArray(config) {
        var tempConfig, bestMoment, scoreToBeat, i, currentScore, validFormatFound, bestFormatIsValid = false, defaultDatePartsNow = {}, configfLen = config._f.length;
        if (configfLen === 0) {
          getParsingFlags(config).invalidFormat = true;
          config._d = /* @__PURE__ */ new Date(NaN);
          return;
        }
        for (i = 0; i < configfLen; i++) {
          currentScore = 0;
          validFormatFound = false;
          tempConfig = copyConfig({}, config);
          if (config._useUTC != null) {
            tempConfig._useUTC = config._useUTC;
          }
          tempConfig._defaultDatePartsNow = defaultDatePartsNow;
          tempConfig._f = config._f[i];
          configFromStringAndFormat(tempConfig);
          if (isValid$2(tempConfig)) {
            validFormatFound = true;
          }
          currentScore += getParsingFlags(tempConfig).charsLeftOver;
          currentScore += getParsingFlags(tempConfig).unusedTokens.length * 10;
          getParsingFlags(tempConfig).score = currentScore;
          if (!bestFormatIsValid) {
            if (scoreToBeat == null || currentScore < scoreToBeat || validFormatFound) {
              scoreToBeat = currentScore;
              bestMoment = tempConfig;
              if (validFormatFound) {
                bestFormatIsValid = true;
              }
            }
          } else {
            if (currentScore < scoreToBeat) {
              scoreToBeat = currentScore;
              bestMoment = tempConfig;
            }
          }
        }
        extend(config, bestMoment || tempConfig);
      }
      function configFromObject(config) {
        if (config._d) {
          return;
        }
        var i = normalizeObjectUnits(config._i), dayOrDate = i.day === void 0 ? i.date : i.day;
        config._a = map(
          [i.year, i.month, dayOrDate, i.hour, i.minute, i.second, i.millisecond],
          function(obj) {
            return obj && parseInt(obj, 10);
          }
        );
        configFromArray(config);
      }
      function createFromConfig(config) {
        var res = new Moment(checkOverflow(prepareConfig(config)));
        if (res._nextDay) {
          res.add(1, "d");
          res._nextDay = void 0;
        }
        return res;
      }
      function prepareConfig(config) {
        var input = config._i, format2 = config._f;
        config._locale = config._locale || getLocale(config._l);
        if (input === null || format2 === void 0 && input === "") {
          return createInvalid$1({ nullInput: true });
        }
        if (typeof input === "string") {
          config._i = input = config._locale.preparse(input);
        }
        if (isMoment(input)) {
          return new Moment(checkOverflow(input));
        } else if (isDate(input)) {
          config._d = input;
        } else if (isArray(format2)) {
          configFromStringAndArray(config);
        } else if (format2) {
          configFromStringAndFormat(config);
        } else {
          configFromInput(config);
        }
        if (!isValid$2(config)) {
          config._d = null;
        }
        return config;
      }
      function configFromInput(config) {
        var input = config._i;
        if (isUndefined(input)) {
          config._d = new Date(hooks.now());
        } else if (isDate(input)) {
          config._d = new Date(input.valueOf());
        } else if (typeof input === "string") {
          configFromString(config);
        } else if (isArray(input)) {
          config._a = map(input.slice(0), function(obj) {
            return parseInt(obj, 10);
          });
          configFromArray(config);
        } else if (isObject2(input)) {
          configFromObject(config);
        } else if (isNumber(input)) {
          config._d = new Date(input);
        } else {
          hooks.createFromInputFallback(config);
        }
      }
      function createLocalOrUTC(input, format2, locale2, strict, isUTC) {
        var c = {};
        if (format2 === true || format2 === false) {
          strict = format2;
          format2 = void 0;
        }
        if (locale2 === true || locale2 === false) {
          strict = locale2;
          locale2 = void 0;
        }
        if (isObject2(input) && isObjectEmpty(input) || isArray(input) && input.length === 0) {
          input = void 0;
        }
        c._isAMomentObject = true;
        c._useUTC = c._isUTC = isUTC;
        c._l = locale2;
        c._i = input;
        c._f = format2;
        c._strict = strict;
        return createFromConfig(c);
      }
      function createLocal(input, format2, locale2, strict) {
        return createLocalOrUTC(input, format2, locale2, strict, false);
      }
      var prototypeMin = deprecate(
        "moment().min is deprecated, use moment.max instead. http://momentjs.com/guides/#/warnings/min-max/",
        function() {
          var other = createLocal.apply(null, arguments);
          if (this.isValid() && other.isValid()) {
            return other < this ? this : other;
          } else {
            return createInvalid$1();
          }
        }
      ), prototypeMax = deprecate(
        "moment().max is deprecated, use moment.min instead. http://momentjs.com/guides/#/warnings/min-max/",
        function() {
          var other = createLocal.apply(null, arguments);
          if (this.isValid() && other.isValid()) {
            return other > this ? this : other;
          } else {
            return createInvalid$1();
          }
        }
      );
      function pickBy(fn, moments) {
        var res, i;
        if (moments.length === 1 && isArray(moments[0])) {
          moments = moments[0];
        }
        if (!moments.length) {
          return createLocal();
        }
        for (i = 0; i < moments.length; ++i) {
          if (isMoment(moments[i])) {
            res = moments[i];
            break;
          }
        }
        if (!res) {
          return createInvalid$1();
        }
        for (++i; i < moments.length; ++i) {
          if (isMoment(moments[i]) && (!moments[i].isValid() || moments[i][fn](res))) {
            res = moments[i];
          }
        }
        return res;
      }
      function min() {
        var args = [].slice.call(arguments, 0);
        return pickBy("isBefore", args);
      }
      function max() {
        var args = [].slice.call(arguments, 0);
        return pickBy("isAfter", args);
      }
      var now = function() {
        return Date.now ? Date.now() : +/* @__PURE__ */ new Date();
      };
      var ordering = [
        "year",
        "quarter",
        "month",
        "week",
        "day",
        "hour",
        "minute",
        "second",
        "millisecond"
      ];
      function isDurationValid(m) {
        var key, unitHasDecimal = false, i, orderLen = ordering.length;
        for (key in m) {
          if (hasOwnProp(m, key) && !(indexOf.call(ordering, key) !== -1 && (m[key] == null || !isNaN(m[key])))) {
            return false;
          }
        }
        for (i = 0; i < orderLen; ++i) {
          if (m[ordering[i]]) {
            if (unitHasDecimal) {
              return false;
            }
            if (parseFloat(m[ordering[i]]) !== toInt(m[ordering[i]])) {
              unitHasDecimal = true;
            }
          }
        }
        return true;
      }
      function isValid$1() {
        return this._isValid;
      }
      function createInvalid() {
        return createDuration(NaN);
      }
      function Duration(duration) {
        var normalizedInput = normalizeObjectUnits(duration), years2 = normalizedInput.year || 0, quarters = normalizedInput.quarter || 0, months2 = normalizedInput.month || 0, weeks2 = normalizedInput.week || normalizedInput.isoWeek || 0, days2 = normalizedInput.day || 0, hours2 = normalizedInput.hour || 0, minutes2 = normalizedInput.minute || 0, seconds2 = normalizedInput.second || 0, milliseconds2 = normalizedInput.millisecond || 0;
        this._isValid = isDurationValid(normalizedInput);
        this._milliseconds = +milliseconds2 + seconds2 * 1e3 + // 1000
        minutes2 * 6e4 + // 1000 * 60
        hours2 * 1e3 * 60 * 60;
        this._days = +days2 + weeks2 * 7;
        this._months = +months2 + quarters * 3 + years2 * 12;
        this._data = {};
        this._locale = getLocale();
        this._bubble();
      }
      function isDuration(obj) {
        return obj instanceof Duration;
      }
      function absRound(number) {
        if (number < 0) {
          return Math.round(-1 * number) * -1;
        } else {
          return Math.round(number);
        }
      }
      function compareArrays(array1, array2, dontConvert) {
        var len = Math.min(array1.length, array2.length), lengthDiff = Math.abs(array1.length - array2.length), diffs = 0, i;
        for (i = 0; i < len; i++) {
          if (toInt(array1[i]) !== toInt(array2[i])) {
            diffs++;
          }
        }
        return diffs + lengthDiff;
      }
      function offset(token2, separator) {
        addFormatToken(token2, 0, 0, function() {
          var offset2 = this.utcOffset(), sign2 = "+";
          if (offset2 < 0) {
            offset2 = -offset2;
            sign2 = "-";
          }
          return sign2 + zeroFill(~~(offset2 / 60), 2) + separator + zeroFill(~~offset2 % 60, 2);
        });
      }
      offset("Z", ":");
      offset("ZZ", "");
      addRegexToken("Z", matchShortOffset);
      addRegexToken("ZZ", matchShortOffset);
      addParseToken(["Z", "ZZ"], function(input, array, config) {
        var offset2 = offsetFromString(matchShortOffset, input);
        config._useUTC = true;
        config._tzm = offset2;
        if (offset2 === null) {
          getParsingFlags(config).invalidOffset = input;
        }
      });
      var chunkOffset = /([\+\-]|\d\d)/gi;
      function offsetFromString(matcher, string) {
        var matches = (string || "").match(matcher), chunk, parts, minutes2;
        if (matches === null) {
          return null;
        }
        chunk = matches[matches.length - 1] || [];
        parts = (chunk + "").match(chunkOffset) || ["-", 0, 0];
        minutes2 = +(parts[1] * 60) + toInt(parts[2]);
        if (toInt(parts[2]) > 59 || (parts[0] === "+" ? minutes2 > 14 * 60 : minutes2 > 12 * 60)) {
          return null;
        }
        return minutes2 === 0 ? 0 : parts[0] === "+" ? minutes2 : -minutes2;
      }
      function cloneWithOffset(input, model) {
        var res, diff2;
        if (model._isUTC) {
          res = model.clone();
          diff2 = (isMoment(input) || isDate(input) ? input.valueOf() : createLocal(input).valueOf()) - res.valueOf();
          res._d.setTime(res._d.valueOf() + diff2);
          hooks.updateOffset(res, false);
          return res;
        } else {
          return createLocal(input).local();
        }
      }
      function getDateOffset(m) {
        return -Math.round(m._d.getTimezoneOffset());
      }
      hooks.updateOffset = function() {
      };
      function getSetOffset(input, keepLocalTime, keepMinutes) {
        var offset2 = this._offset || 0, localAdjust;
        if (!this.isValid()) {
          return input != null ? this : NaN;
        }
        if (input != null) {
          if (typeof input === "string") {
            input = offsetFromString(matchShortOffset, input);
            if (input === null) {
              return this;
            }
          } else if (Math.abs(input) < 16 && !keepMinutes) {
            input = input * 60;
          }
          if (!this._isUTC && keepLocalTime) {
            localAdjust = getDateOffset(this);
          }
          this._offset = input;
          this._isUTC = true;
          if (localAdjust != null) {
            this.add(localAdjust, "m");
          }
          if (offset2 !== input) {
            if (!keepLocalTime || this._changeInProgress) {
              addSubtract$1(
                this,
                createDuration(input - offset2, "m"),
                1,
                false
              );
            } else if (!this._changeInProgress) {
              this._changeInProgress = true;
              hooks.updateOffset(this, true);
              this._changeInProgress = null;
            }
          }
          return this;
        } else {
          return this._isUTC ? offset2 : getDateOffset(this);
        }
      }
      function getSetZone(input, keepLocalTime) {
        if (input != null) {
          if (typeof input !== "string") {
            input = -input;
          }
          this.utcOffset(input, keepLocalTime);
          return this;
        } else {
          return -this.utcOffset();
        }
      }
      function setOffsetToUTC(keepLocalTime) {
        return this.utcOffset(0, keepLocalTime);
      }
      function setOffsetToLocal(keepLocalTime) {
        if (this._isUTC) {
          this.utcOffset(0, keepLocalTime);
          this._isUTC = false;
          if (keepLocalTime) {
            this.subtract(getDateOffset(this), "m");
          }
        }
        return this;
      }
      function setOffsetToParsedOffset() {
        if (this._tzm != null) {
          this.utcOffset(this._tzm, false, true);
        } else if (typeof this._i === "string") {
          var tZone = offsetFromString(matchOffset, this._i);
          if (tZone != null) {
            this.utcOffset(tZone);
          } else {
            this.utcOffset(0, true);
          }
        }
        return this;
      }
      function hasAlignedHourOffset(input) {
        if (!this.isValid()) {
          return false;
        }
        input = input ? createLocal(input).utcOffset() : 0;
        return (this.utcOffset() - input) % 60 === 0;
      }
      function isDaylightSavingTime() {
        return this.utcOffset() > this.clone().month(0).utcOffset() || this.utcOffset() > this.clone().month(5).utcOffset();
      }
      function isDaylightSavingTimeShifted() {
        if (!isUndefined(this._isDSTShifted)) {
          return this._isDSTShifted;
        }
        var c = {}, other;
        copyConfig(c, this);
        c = prepareConfig(c);
        if (c._a) {
          other = c._isUTC ? createUTC(c._a) : createLocal(c._a);
          this._isDSTShifted = this.isValid() && compareArrays(c._a, other.toArray()) > 0;
        } else {
          this._isDSTShifted = false;
        }
        return this._isDSTShifted;
      }
      function isLocal() {
        return this.isValid() ? !this._isUTC : false;
      }
      function isUtcOffset() {
        return this.isValid() ? this._isUTC : false;
      }
      function isUtc() {
        return this.isValid() ? this._isUTC && this._offset === 0 : false;
      }
      var aspNetRegex = /^(-|\+)?(?:(\d*)[. ])?(\d+):(\d+)(?::(\d+)(\.\d*)?)?$/, isoRegex = /^(-|\+)?P(?:([-+]?[0-9,.]*)Y)?(?:([-+]?[0-9,.]*)M)?(?:([-+]?[0-9,.]*)W)?(?:([-+]?[0-9,.]*)D)?(?:T(?:([-+]?[0-9,.]*)H)?(?:([-+]?[0-9,.]*)M)?(?:([-+]?[0-9,.]*)S)?)?$/;
      function createDuration(input, key) {
        var duration = input, match = null, sign2, ret, diffRes;
        if (isDuration(input)) {
          duration = {
            ms: input._milliseconds,
            d: input._days,
            M: input._months
          };
        } else if (isNumber(input) || !isNaN(+input)) {
          duration = {};
          if (key) {
            duration[key] = +input;
          } else {
            duration.milliseconds = +input;
          }
        } else if (match = aspNetRegex.exec(input)) {
          sign2 = match[1] === "-" ? -1 : 1;
          duration = {
            y: 0,
            d: toInt(match[DATE]) * sign2,
            h: toInt(match[HOUR]) * sign2,
            m: toInt(match[MINUTE]) * sign2,
            s: toInt(match[SECOND]) * sign2,
            ms: toInt(absRound(match[MILLISECOND] * 1e3)) * sign2
            // the millisecond decimal point is included in the match
          };
        } else if (match = isoRegex.exec(input)) {
          sign2 = match[1] === "-" ? -1 : 1;
          duration = {
            y: parseIso(match[2], sign2),
            M: parseIso(match[3], sign2),
            w: parseIso(match[4], sign2),
            d: parseIso(match[5], sign2),
            h: parseIso(match[6], sign2),
            m: parseIso(match[7], sign2),
            s: parseIso(match[8], sign2)
          };
        } else if (duration == null) {
          duration = {};
        } else if (typeof duration === "object" && ("from" in duration || "to" in duration)) {
          diffRes = momentsDifference(
            createLocal(duration.from),
            createLocal(duration.to)
          );
          duration = {};
          duration.ms = diffRes.milliseconds;
          duration.M = diffRes.months;
        }
        ret = new Duration(duration);
        if (isDuration(input) && hasOwnProp(input, "_locale")) {
          ret._locale = input._locale;
        }
        if (isDuration(input) && hasOwnProp(input, "_isValid")) {
          ret._isValid = input._isValid;
        }
        return ret;
      }
      createDuration.fn = Duration.prototype;
      createDuration.invalid = createInvalid;
      function parseIso(inp, sign2) {
        var res = inp && parseFloat(inp.replace(",", "."));
        return (isNaN(res) ? 0 : res) * sign2;
      }
      function positiveMomentsDifference(base, other) {
        var res = {};
        res.months = other.month() - base.month() + (other.year() - base.year()) * 12;
        if (base.clone().add(res.months, "M").isAfter(other)) {
          --res.months;
        }
        res.milliseconds = +other - +base.clone().add(res.months, "M");
        return res;
      }
      function momentsDifference(base, other) {
        var res;
        if (!(base.isValid() && other.isValid())) {
          return { milliseconds: 0, months: 0 };
        }
        other = cloneWithOffset(other, base);
        if (base.isBefore(other)) {
          res = positiveMomentsDifference(base, other);
        } else {
          res = positiveMomentsDifference(other, base);
          res.milliseconds = -res.milliseconds;
          res.months = -res.months;
        }
        return res;
      }
      function createAdder(direction, name) {
        return function(val, period) {
          var dur, tmp;
          if (period !== null && !isNaN(+period)) {
            deprecateSimple(
              name,
              "moment()." + name + "(period, number) is deprecated. Please use moment()." + name + "(number, period). See http://momentjs.com/guides/#/warnings/add-inverted-param/ for more info."
            );
            tmp = val;
            val = period;
            period = tmp;
          }
          dur = createDuration(val, period);
          addSubtract$1(this, dur, direction);
          return this;
        };
      }
      function addSubtract$1(mom, duration, isAdding, updateOffset) {
        var milliseconds2 = duration._milliseconds, days2 = absRound(duration._days), months2 = absRound(duration._months);
        if (!mom.isValid()) {
          return;
        }
        updateOffset = updateOffset == null ? true : updateOffset;
        if (months2) {
          setMonth(mom, get$2(mom, "Month") + months2 * isAdding);
        }
        if (days2) {
          set$1(mom, "Date", get$2(mom, "Date") + days2 * isAdding);
        }
        if (milliseconds2) {
          mom._d.setTime(mom._d.valueOf() + milliseconds2 * isAdding);
        }
        if (updateOffset) {
          hooks.updateOffset(mom, days2 || months2);
        }
      }
      var add$1 = createAdder(1, "add"), subtract$1 = createAdder(-1, "subtract");
      function isString(input) {
        return typeof input === "string" || input instanceof String;
      }
      function isMomentInput(input) {
        return isMoment(input) || isDate(input) || isString(input) || isNumber(input) || isNumberOrStringArray(input) || isMomentInputObject(input) || input === null || input === void 0;
      }
      function isMomentInputObject(input) {
        var objectTest = isObject2(input) && !isObjectEmpty(input), propertyTest = false, properties = [
          "years",
          "year",
          "y",
          "months",
          "month",
          "M",
          "days",
          "day",
          "d",
          "dates",
          "date",
          "D",
          "hours",
          "hour",
          "h",
          "minutes",
          "minute",
          "m",
          "seconds",
          "second",
          "s",
          "milliseconds",
          "millisecond",
          "ms"
        ], i, property, propertyLen = properties.length;
        for (i = 0; i < propertyLen; i += 1) {
          property = properties[i];
          propertyTest = propertyTest || hasOwnProp(input, property);
        }
        return objectTest && propertyTest;
      }
      function isNumberOrStringArray(input) {
        var arrayTest = isArray(input), dataTypeTest = false;
        if (arrayTest) {
          dataTypeTest = input.filter(function(item) {
            return !isNumber(item) && isString(input);
          }).length === 0;
        }
        return arrayTest && dataTypeTest;
      }
      function isCalendarSpec(input) {
        var objectTest = isObject2(input) && !isObjectEmpty(input), propertyTest = false, properties = [
          "sameDay",
          "nextDay",
          "lastDay",
          "nextWeek",
          "lastWeek",
          "sameElse"
        ], i, property;
        for (i = 0; i < properties.length; i += 1) {
          property = properties[i];
          propertyTest = propertyTest || hasOwnProp(input, property);
        }
        return objectTest && propertyTest;
      }
      function getCalendarFormat(myMoment, now2) {
        var diff2 = myMoment.diff(now2, "days", true);
        return diff2 < -6 ? "sameElse" : diff2 < -1 ? "lastWeek" : diff2 < 0 ? "lastDay" : diff2 < 1 ? "sameDay" : diff2 < 2 ? "nextDay" : diff2 < 7 ? "nextWeek" : "sameElse";
      }
      function calendar(time, formats) {
        if (arguments.length === 1) {
          if (!arguments[0]) {
            time = void 0;
            formats = void 0;
          } else if (isMomentInput(arguments[0])) {
            time = arguments[0];
            formats = void 0;
          } else if (isCalendarSpec(arguments[0])) {
            formats = arguments[0];
            time = void 0;
          }
        }
        var now2 = time || createLocal(), sod = cloneWithOffset(now2, this).startOf("day"), format2 = hooks.calendarFormat(this, sod) || "sameElse", output = formats && (isFunction(formats[format2]) ? formats[format2].call(this, now2) : formats[format2]);
        return this.format(
          output || this.localeData().calendar(format2, this, createLocal(now2))
        );
      }
      function clone$1() {
        return new Moment(this);
      }
      function isAfter(input, units) {
        var localInput = isMoment(input) ? input : createLocal(input);
        if (!(this.isValid() && localInput.isValid())) {
          return false;
        }
        units = normalizeUnits(units) || "millisecond";
        if (units === "millisecond") {
          return this.valueOf() > localInput.valueOf();
        } else {
          return localInput.valueOf() < this.clone().startOf(units).valueOf();
        }
      }
      function isBefore(input, units) {
        var localInput = isMoment(input) ? input : createLocal(input);
        if (!(this.isValid() && localInput.isValid())) {
          return false;
        }
        units = normalizeUnits(units) || "millisecond";
        if (units === "millisecond") {
          return this.valueOf() < localInput.valueOf();
        } else {
          return this.clone().endOf(units).valueOf() < localInput.valueOf();
        }
      }
      function isBetween(from2, to2, units, inclusivity) {
        var localFrom = isMoment(from2) ? from2 : createLocal(from2), localTo = isMoment(to2) ? to2 : createLocal(to2);
        if (!(this.isValid() && localFrom.isValid() && localTo.isValid())) {
          return false;
        }
        inclusivity = inclusivity || "()";
        return (inclusivity[0] === "(" ? this.isAfter(localFrom, units) : !this.isBefore(localFrom, units)) && (inclusivity[1] === ")" ? this.isBefore(localTo, units) : !this.isAfter(localTo, units));
      }
      function isSame(input, units) {
        var localInput = isMoment(input) ? input : createLocal(input), inputMs;
        if (!(this.isValid() && localInput.isValid())) {
          return false;
        }
        units = normalizeUnits(units) || "millisecond";
        if (units === "millisecond") {
          return this.valueOf() === localInput.valueOf();
        } else {
          inputMs = localInput.valueOf();
          return this.clone().startOf(units).valueOf() <= inputMs && inputMs <= this.clone().endOf(units).valueOf();
        }
      }
      function isSameOrAfter(input, units) {
        return this.isSame(input, units) || this.isAfter(input, units);
      }
      function isSameOrBefore(input, units) {
        return this.isSame(input, units) || this.isBefore(input, units);
      }
      function diff(input, units, asFloat) {
        var that, zoneDelta, output;
        if (!this.isValid()) {
          return NaN;
        }
        that = cloneWithOffset(input, this);
        if (!that.isValid()) {
          return NaN;
        }
        zoneDelta = (that.utcOffset() - this.utcOffset()) * 6e4;
        units = normalizeUnits(units);
        switch (units) {
          case "year":
            output = monthDiff(this, that) / 12;
            break;
          case "month":
            output = monthDiff(this, that);
            break;
          case "quarter":
            output = monthDiff(this, that) / 3;
            break;
          case "second":
            output = (this - that) / 1e3;
            break;
          // 1000
          case "minute":
            output = (this - that) / 6e4;
            break;
          // 1000 * 60
          case "hour":
            output = (this - that) / 36e5;
            break;
          // 1000 * 60 * 60
          case "day":
            output = (this - that - zoneDelta) / 864e5;
            break;
          // 1000 * 60 * 60 * 24, negate dst
          case "week":
            output = (this - that - zoneDelta) / 6048e5;
            break;
          // 1000 * 60 * 60 * 24 * 7, negate dst
          default:
            output = this - that;
        }
        return asFloat ? output : absFloor(output);
      }
      function monthDiff(a, b) {
        if (a.date() < b.date()) {
          return -monthDiff(b, a);
        }
        var wholeMonthDiff = (b.year() - a.year()) * 12 + (b.month() - a.month()), anchor = a.clone().add(wholeMonthDiff, "months"), anchor2, adjust;
        if (b - anchor < 0) {
          anchor2 = a.clone().add(wholeMonthDiff - 1, "months");
          adjust = (b - anchor) / (anchor - anchor2);
        } else {
          anchor2 = a.clone().add(wholeMonthDiff + 1, "months");
          adjust = (b - anchor) / (anchor2 - anchor);
        }
        return -(wholeMonthDiff + adjust) || 0;
      }
      hooks.defaultFormat = "YYYY-MM-DDTHH:mm:ssZ";
      hooks.defaultFormatUtc = "YYYY-MM-DDTHH:mm:ss[Z]";
      function toString() {
        return this.clone().locale("en").format("ddd MMM DD YYYY HH:mm:ss [GMT]ZZ");
      }
      function toISOString$1(keepOffset) {
        if (!this.isValid()) {
          return null;
        }
        var utc = keepOffset !== true, m = utc ? this.clone().utc() : this;
        if (m.year() < 0 || m.year() > 9999) {
          return formatMoment(
            m,
            utc ? "YYYYYY-MM-DD[T]HH:mm:ss.SSS[Z]" : "YYYYYY-MM-DD[T]HH:mm:ss.SSSZ"
          );
        }
        if (isFunction(Date.prototype.toISOString)) {
          if (utc) {
            return this.toDate().toISOString();
          } else {
            return new Date(this.valueOf() + this.utcOffset() * 60 * 1e3).toISOString().replace("Z", formatMoment(m, "Z"));
          }
        }
        return formatMoment(
          m,
          utc ? "YYYY-MM-DD[T]HH:mm:ss.SSS[Z]" : "YYYY-MM-DD[T]HH:mm:ss.SSSZ"
        );
      }
      function inspect() {
        if (!this.isValid()) {
          return "moment.invalid(/* " + this._i + " */)";
        }
        var func = "moment", zone = "", prefix, year, datetime, suffix;
        if (!this.isLocal()) {
          func = this.utcOffset() === 0 ? "moment.utc" : "moment.parseZone";
          zone = "Z";
        }
        prefix = "[" + func + '("]';
        year = 0 <= this.year() && this.year() <= 9999 ? "YYYY" : "YYYYYY";
        datetime = "-MM-DD[T]HH:mm:ss.SSS";
        suffix = zone + '[")]';
        return this.format(prefix + year + datetime + suffix);
      }
      function format(inputString) {
        if (!inputString) {
          inputString = this.isUtc() ? hooks.defaultFormatUtc : hooks.defaultFormat;
        }
        var output = formatMoment(this, inputString);
        return this.localeData().postformat(output);
      }
      function from(time, withoutSuffix) {
        if (this.isValid() && (isMoment(time) && time.isValid() || createLocal(time).isValid())) {
          return createDuration({ to: this, from: time }).locale(this.locale()).humanize(!withoutSuffix);
        } else {
          return this.localeData().invalidDate();
        }
      }
      function fromNow(withoutSuffix) {
        return this.from(createLocal(), withoutSuffix);
      }
      function to(time, withoutSuffix) {
        if (this.isValid() && (isMoment(time) && time.isValid() || createLocal(time).isValid())) {
          return createDuration({ from: this, to: time }).locale(this.locale()).humanize(!withoutSuffix);
        } else {
          return this.localeData().invalidDate();
        }
      }
      function toNow(withoutSuffix) {
        return this.to(createLocal(), withoutSuffix);
      }
      function locale(key) {
        var newLocaleData;
        if (key === void 0) {
          return this._locale._abbr;
        } else {
          newLocaleData = getLocale(key);
          if (newLocaleData != null) {
            this._locale = newLocaleData;
          }
          return this;
        }
      }
      var lang = deprecate(
        "moment().lang() is deprecated. Instead, use moment().localeData() to get the language configuration. Use moment().locale() to change languages.",
        function(key) {
          if (key === void 0) {
            return this.localeData();
          } else {
            return this.locale(key);
          }
        }
      );
      function localeData() {
        return this._locale;
      }
      var MS_PER_SECOND = 1e3, MS_PER_MINUTE = 60 * MS_PER_SECOND, MS_PER_HOUR = 60 * MS_PER_MINUTE, MS_PER_400_YEARS = (365 * 400 + 97) * 24 * MS_PER_HOUR;
      function mod(dividend, divisor) {
        return (dividend % divisor + divisor) % divisor;
      }
      function localStartOfDate(y, m, d) {
        if (y < 100 && y >= 0) {
          return new Date(y + 400, m, d) - MS_PER_400_YEARS;
        } else {
          return new Date(y, m, d).valueOf();
        }
      }
      function utcStartOfDate(y, m, d) {
        if (y < 100 && y >= 0) {
          return Date.UTC(y + 400, m, d) - MS_PER_400_YEARS;
        } else {
          return Date.UTC(y, m, d);
        }
      }
      function startOf(units) {
        var time, startOfDate;
        units = normalizeUnits(units);
        if (units === void 0 || units === "millisecond" || !this.isValid()) {
          return this;
        }
        startOfDate = this._isUTC ? utcStartOfDate : localStartOfDate;
        switch (units) {
          case "year":
            time = startOfDate(this.year(), 0, 1);
            break;
          case "quarter":
            time = startOfDate(
              this.year(),
              this.month() - this.month() % 3,
              1
            );
            break;
          case "month":
            time = startOfDate(this.year(), this.month(), 1);
            break;
          case "week":
            time = startOfDate(
              this.year(),
              this.month(),
              this.date() - this.weekday()
            );
            break;
          case "isoWeek":
            time = startOfDate(
              this.year(),
              this.month(),
              this.date() - (this.isoWeekday() - 1)
            );
            break;
          case "day":
          case "date":
            time = startOfDate(this.year(), this.month(), this.date());
            break;
          case "hour":
            time = this._d.valueOf();
            time -= mod(
              time + (this._isUTC ? 0 : this.utcOffset() * MS_PER_MINUTE),
              MS_PER_HOUR
            );
            break;
          case "minute":
            time = this._d.valueOf();
            time -= mod(time, MS_PER_MINUTE);
            break;
          case "second":
            time = this._d.valueOf();
            time -= mod(time, MS_PER_SECOND);
            break;
        }
        this._d.setTime(time);
        hooks.updateOffset(this, true);
        return this;
      }
      function endOf(units) {
        var time, startOfDate;
        units = normalizeUnits(units);
        if (units === void 0 || units === "millisecond" || !this.isValid()) {
          return this;
        }
        startOfDate = this._isUTC ? utcStartOfDate : localStartOfDate;
        switch (units) {
          case "year":
            time = startOfDate(this.year() + 1, 0, 1) - 1;
            break;
          case "quarter":
            time = startOfDate(
              this.year(),
              this.month() - this.month() % 3 + 3,
              1
            ) - 1;
            break;
          case "month":
            time = startOfDate(this.year(), this.month() + 1, 1) - 1;
            break;
          case "week":
            time = startOfDate(
              this.year(),
              this.month(),
              this.date() - this.weekday() + 7
            ) - 1;
            break;
          case "isoWeek":
            time = startOfDate(
              this.year(),
              this.month(),
              this.date() - (this.isoWeekday() - 1) + 7
            ) - 1;
            break;
          case "day":
          case "date":
            time = startOfDate(this.year(), this.month(), this.date() + 1) - 1;
            break;
          case "hour":
            time = this._d.valueOf();
            time += MS_PER_HOUR - mod(
              time + (this._isUTC ? 0 : this.utcOffset() * MS_PER_MINUTE),
              MS_PER_HOUR
            ) - 1;
            break;
          case "minute":
            time = this._d.valueOf();
            time += MS_PER_MINUTE - mod(time, MS_PER_MINUTE) - 1;
            break;
          case "second":
            time = this._d.valueOf();
            time += MS_PER_SECOND - mod(time, MS_PER_SECOND) - 1;
            break;
        }
        this._d.setTime(time);
        hooks.updateOffset(this, true);
        return this;
      }
      function valueOf$1() {
        return this._d.valueOf() - (this._offset || 0) * 6e4;
      }
      function unix() {
        return Math.floor(this.valueOf() / 1e3);
      }
      function toDate() {
        return new Date(this.valueOf());
      }
      function toArray() {
        var m = this;
        return [
          m.year(),
          m.month(),
          m.date(),
          m.hour(),
          m.minute(),
          m.second(),
          m.millisecond()
        ];
      }
      function toObject() {
        var m = this;
        return {
          years: m.year(),
          months: m.month(),
          date: m.date(),
          hours: m.hours(),
          minutes: m.minutes(),
          seconds: m.seconds(),
          milliseconds: m.milliseconds()
        };
      }
      function toJSON() {
        return this.isValid() ? this.toISOString() : null;
      }
      function isValid() {
        return isValid$2(this);
      }
      function parsingFlags() {
        return extend({}, getParsingFlags(this));
      }
      function invalidAt() {
        return getParsingFlags(this).overflow;
      }
      function creationData() {
        return {
          input: this._i,
          format: this._f,
          locale: this._locale,
          isUTC: this._isUTC,
          strict: this._strict
        };
      }
      addFormatToken("N", 0, 0, "eraAbbr");
      addFormatToken("NN", 0, 0, "eraAbbr");
      addFormatToken("NNN", 0, 0, "eraAbbr");
      addFormatToken("NNNN", 0, 0, "eraName");
      addFormatToken("NNNNN", 0, 0, "eraNarrow");
      addFormatToken("y", ["y", 1], "yo", "eraYear");
      addFormatToken("y", ["yy", 2], 0, "eraYear");
      addFormatToken("y", ["yyy", 3], 0, "eraYear");
      addFormatToken("y", ["yyyy", 4], 0, "eraYear");
      addRegexToken("N", matchEraAbbr);
      addRegexToken("NN", matchEraAbbr);
      addRegexToken("NNN", matchEraAbbr);
      addRegexToken("NNNN", matchEraName);
      addRegexToken("NNNNN", matchEraNarrow);
      addParseToken(
        ["N", "NN", "NNN", "NNNN", "NNNNN"],
        function(input, array, config, token2) {
          var era = config._locale.erasParse(input, token2, config._strict);
          if (era) {
            getParsingFlags(config).era = era;
          } else {
            getParsingFlags(config).invalidEra = input;
          }
        }
      );
      addRegexToken("y", matchUnsigned);
      addRegexToken("yy", matchUnsigned);
      addRegexToken("yyy", matchUnsigned);
      addRegexToken("yyyy", matchUnsigned);
      addRegexToken("yo", matchEraYearOrdinal);
      addParseToken(["y", "yy", "yyy", "yyyy"], YEAR);
      addParseToken(["yo"], function(input, array, config, token2) {
        var match;
        if (config._locale._eraYearOrdinalRegex) {
          match = input.match(config._locale._eraYearOrdinalRegex);
        }
        if (config._locale.eraYearOrdinalParse) {
          array[YEAR] = config._locale.eraYearOrdinalParse(input, match);
        } else {
          array[YEAR] = parseInt(input, 10);
        }
      });
      function localeEras(m, format2) {
        var i, l, date, eras = this._eras || getLocale("en")._eras;
        for (i = 0, l = eras.length; i < l; ++i) {
          switch (typeof eras[i].since) {
            case "string":
              date = hooks(eras[i].since).startOf("day");
              eras[i].since = date.valueOf();
              break;
          }
          switch (typeof eras[i].until) {
            case "undefined":
              eras[i].until = Infinity;
              break;
            case "string":
              date = hooks(eras[i].until).startOf("day").valueOf();
              eras[i].until = date.valueOf();
              break;
          }
        }
        return eras;
      }
      function localeErasParse(eraName, format2, strict) {
        var i, l, eras = this.eras(), name, abbr, narrow;
        eraName = eraName.toUpperCase();
        for (i = 0, l = eras.length; i < l; ++i) {
          name = eras[i].name.toUpperCase();
          abbr = eras[i].abbr.toUpperCase();
          narrow = eras[i].narrow.toUpperCase();
          if (strict) {
            switch (format2) {
              case "N":
              case "NN":
              case "NNN":
                if (abbr === eraName) {
                  return eras[i];
                }
                break;
              case "NNNN":
                if (name === eraName) {
                  return eras[i];
                }
                break;
              case "NNNNN":
                if (narrow === eraName) {
                  return eras[i];
                }
                break;
            }
          } else if ([name, abbr, narrow].indexOf(eraName) >= 0) {
            return eras[i];
          }
        }
      }
      function localeErasConvertYear(era, year) {
        var dir = era.since <= era.until ? 1 : -1;
        if (year === void 0) {
          return hooks(era.since).year();
        } else {
          return hooks(era.since).year() + (year - era.offset) * dir;
        }
      }
      function getEraName() {
        var i, l, val, eras = this.localeData().eras();
        for (i = 0, l = eras.length; i < l; ++i) {
          val = this.clone().startOf("day").valueOf();
          if (eras[i].since <= val && val <= eras[i].until) {
            return eras[i].name;
          }
          if (eras[i].until <= val && val <= eras[i].since) {
            return eras[i].name;
          }
        }
        return "";
      }
      function getEraNarrow() {
        var i, l, val, eras = this.localeData().eras();
        for (i = 0, l = eras.length; i < l; ++i) {
          val = this.clone().startOf("day").valueOf();
          if (eras[i].since <= val && val <= eras[i].until) {
            return eras[i].narrow;
          }
          if (eras[i].until <= val && val <= eras[i].since) {
            return eras[i].narrow;
          }
        }
        return "";
      }
      function getEraAbbr() {
        var i, l, val, eras = this.localeData().eras();
        for (i = 0, l = eras.length; i < l; ++i) {
          val = this.clone().startOf("day").valueOf();
          if (eras[i].since <= val && val <= eras[i].until) {
            return eras[i].abbr;
          }
          if (eras[i].until <= val && val <= eras[i].since) {
            return eras[i].abbr;
          }
        }
        return "";
      }
      function getEraYear() {
        var i, l, dir, val, eras = this.localeData().eras();
        for (i = 0, l = eras.length; i < l; ++i) {
          dir = eras[i].since <= eras[i].until ? 1 : -1;
          val = this.clone().startOf("day").valueOf();
          if (eras[i].since <= val && val <= eras[i].until || eras[i].until <= val && val <= eras[i].since) {
            return (this.year() - hooks(eras[i].since).year()) * dir + eras[i].offset;
          }
        }
        return this.year();
      }
      function erasNameRegex(isStrict) {
        if (!hasOwnProp(this, "_erasNameRegex")) {
          computeErasParse.call(this);
        }
        return isStrict ? this._erasNameRegex : this._erasRegex;
      }
      function erasAbbrRegex(isStrict) {
        if (!hasOwnProp(this, "_erasAbbrRegex")) {
          computeErasParse.call(this);
        }
        return isStrict ? this._erasAbbrRegex : this._erasRegex;
      }
      function erasNarrowRegex(isStrict) {
        if (!hasOwnProp(this, "_erasNarrowRegex")) {
          computeErasParse.call(this);
        }
        return isStrict ? this._erasNarrowRegex : this._erasRegex;
      }
      function matchEraAbbr(isStrict, locale2) {
        return locale2.erasAbbrRegex(isStrict);
      }
      function matchEraName(isStrict, locale2) {
        return locale2.erasNameRegex(isStrict);
      }
      function matchEraNarrow(isStrict, locale2) {
        return locale2.erasNarrowRegex(isStrict);
      }
      function matchEraYearOrdinal(isStrict, locale2) {
        return locale2._eraYearOrdinalRegex || matchUnsigned;
      }
      function computeErasParse() {
        var abbrPieces = [], namePieces = [], narrowPieces = [], mixedPieces = [], i, l, erasName, erasAbbr, erasNarrow, eras = this.eras();
        for (i = 0, l = eras.length; i < l; ++i) {
          erasName = regexEscape(eras[i].name);
          erasAbbr = regexEscape(eras[i].abbr);
          erasNarrow = regexEscape(eras[i].narrow);
          namePieces.push(erasName);
          abbrPieces.push(erasAbbr);
          narrowPieces.push(erasNarrow);
          mixedPieces.push(erasName);
          mixedPieces.push(erasAbbr);
          mixedPieces.push(erasNarrow);
        }
        this._erasRegex = new RegExp("^(" + mixedPieces.join("|") + ")", "i");
        this._erasNameRegex = new RegExp("^(" + namePieces.join("|") + ")", "i");
        this._erasAbbrRegex = new RegExp("^(" + abbrPieces.join("|") + ")", "i");
        this._erasNarrowRegex = new RegExp(
          "^(" + narrowPieces.join("|") + ")",
          "i"
        );
      }
      addFormatToken(0, ["gg", 2], 0, function() {
        return this.weekYear() % 100;
      });
      addFormatToken(0, ["GG", 2], 0, function() {
        return this.isoWeekYear() % 100;
      });
      function addWeekYearFormatToken(token2, getter) {
        addFormatToken(0, [token2, token2.length], 0, getter);
      }
      addWeekYearFormatToken("gggg", "weekYear");
      addWeekYearFormatToken("ggggg", "weekYear");
      addWeekYearFormatToken("GGGG", "isoWeekYear");
      addWeekYearFormatToken("GGGGG", "isoWeekYear");
      addRegexToken("G", matchSigned);
      addRegexToken("g", matchSigned);
      addRegexToken("GG", match1to2, match2);
      addRegexToken("gg", match1to2, match2);
      addRegexToken("GGGG", match1to4, match4);
      addRegexToken("gggg", match1to4, match4);
      addRegexToken("GGGGG", match1to6, match6);
      addRegexToken("ggggg", match1to6, match6);
      addWeekParseToken(
        ["gggg", "ggggg", "GGGG", "GGGGG"],
        function(input, week, config, token2) {
          week[token2.substr(0, 2)] = toInt(input);
        }
      );
      addWeekParseToken(["gg", "GG"], function(input, week, config, token2) {
        week[token2] = hooks.parseTwoDigitYear(input);
      });
      function getSetWeekYear(input) {
        return getSetWeekYearHelper.call(
          this,
          input,
          this.week(),
          this.weekday() + this.localeData()._week.dow,
          this.localeData()._week.dow,
          this.localeData()._week.doy
        );
      }
      function getSetISOWeekYear(input) {
        return getSetWeekYearHelper.call(
          this,
          input,
          this.isoWeek(),
          this.isoWeekday(),
          1,
          4
        );
      }
      function getISOWeeksInYear() {
        return weeksInYear(this.year(), 1, 4);
      }
      function getISOWeeksInISOWeekYear() {
        return weeksInYear(this.isoWeekYear(), 1, 4);
      }
      function getWeeksInYear() {
        var weekInfo = this.localeData()._week;
        return weeksInYear(this.year(), weekInfo.dow, weekInfo.doy);
      }
      function getWeeksInWeekYear() {
        var weekInfo = this.localeData()._week;
        return weeksInYear(this.weekYear(), weekInfo.dow, weekInfo.doy);
      }
      function getSetWeekYearHelper(input, week, weekday, dow, doy) {
        var weeksTarget;
        if (input == null) {
          return weekOfYear(this, dow, doy).year;
        } else {
          weeksTarget = weeksInYear(input, dow, doy);
          if (week > weeksTarget) {
            week = weeksTarget;
          }
          return setWeekAll.call(this, input, week, weekday, dow, doy);
        }
      }
      function setWeekAll(weekYear, week, weekday, dow, doy) {
        var dayOfYearData = dayOfYearFromWeeks(weekYear, week, weekday, dow, doy), date = createUTCDate(dayOfYearData.year, 0, dayOfYearData.dayOfYear);
        this.year(date.getUTCFullYear());
        this.month(date.getUTCMonth());
        this.date(date.getUTCDate());
        return this;
      }
      addFormatToken("Q", 0, "Qo", "quarter");
      addRegexToken("Q", match1);
      addParseToken("Q", function(input, array) {
        array[MONTH] = (toInt(input) - 1) * 3;
      });
      function getSetQuarter(input) {
        return input == null ? Math.ceil((this.month() + 1) / 3) : this.month((input - 1) * 3 + this.month() % 3);
      }
      addFormatToken("D", ["DD", 2], "Do", "date");
      addRegexToken("D", match1to2, match1to2NoLeadingZero);
      addRegexToken("DD", match1to2, match2);
      addRegexToken("Do", function(isStrict, locale2) {
        return isStrict ? locale2._dayOfMonthOrdinalParse || locale2._ordinalParse : locale2._dayOfMonthOrdinalParseLenient;
      });
      addParseToken(["D", "DD"], DATE);
      addParseToken("Do", function(input, array) {
        array[DATE] = toInt(input.match(match1to2)[0]);
      });
      var getSetDayOfMonth = makeGetSet("Date", true);
      addFormatToken("DDD", ["DDDD", 3], "DDDo", "dayOfYear");
      addRegexToken("DDD", match1to3);
      addRegexToken("DDDD", match3);
      addParseToken(["DDD", "DDDD"], function(input, array, config) {
        config._dayOfYear = toInt(input);
      });
      function getSetDayOfYear(input) {
        var dayOfYear = Math.round(
          (this.clone().startOf("day") - this.clone().startOf("year")) / 864e5
        ) + 1;
        return input == null ? dayOfYear : this.add(input - dayOfYear, "d");
      }
      addFormatToken("m", ["mm", 2], 0, "minute");
      addRegexToken("m", match1to2, match1to2HasZero);
      addRegexToken("mm", match1to2, match2);
      addParseToken(["m", "mm"], MINUTE);
      var getSetMinute = makeGetSet("Minutes", false);
      addFormatToken("s", ["ss", 2], 0, "second");
      addRegexToken("s", match1to2, match1to2HasZero);
      addRegexToken("ss", match1to2, match2);
      addParseToken(["s", "ss"], SECOND);
      var getSetSecond = makeGetSet("Seconds", false);
      addFormatToken("S", 0, 0, function() {
        return ~~(this.millisecond() / 100);
      });
      addFormatToken(0, ["SS", 2], 0, function() {
        return ~~(this.millisecond() / 10);
      });
      addFormatToken(0, ["SSS", 3], 0, "millisecond");
      addFormatToken(0, ["SSSS", 4], 0, function() {
        return this.millisecond() * 10;
      });
      addFormatToken(0, ["SSSSS", 5], 0, function() {
        return this.millisecond() * 100;
      });
      addFormatToken(0, ["SSSSSS", 6], 0, function() {
        return this.millisecond() * 1e3;
      });
      addFormatToken(0, ["SSSSSSS", 7], 0, function() {
        return this.millisecond() * 1e4;
      });
      addFormatToken(0, ["SSSSSSSS", 8], 0, function() {
        return this.millisecond() * 1e5;
      });
      addFormatToken(0, ["SSSSSSSSS", 9], 0, function() {
        return this.millisecond() * 1e6;
      });
      addRegexToken("S", match1to3, match1);
      addRegexToken("SS", match1to3, match2);
      addRegexToken("SSS", match1to3, match3);
      var token, getSetMillisecond;
      for (token = "SSSS"; token.length <= 9; token += "S") {
        addRegexToken(token, matchUnsigned);
      }
      function parseMs(input, array) {
        array[MILLISECOND] = toInt(("0." + input) * 1e3);
      }
      for (token = "S"; token.length <= 9; token += "S") {
        addParseToken(token, parseMs);
      }
      getSetMillisecond = makeGetSet("Milliseconds", false);
      addFormatToken("z", 0, 0, "zoneAbbr");
      addFormatToken("zz", 0, 0, "zoneName");
      function getZoneAbbr() {
        return this._isUTC ? "UTC" : "";
      }
      function getZoneName() {
        return this._isUTC ? "Coordinated Universal Time" : "";
      }
      var proto$2 = Moment.prototype;
      proto$2.add = add$1;
      proto$2.calendar = calendar;
      proto$2.clone = clone$1;
      proto$2.diff = diff;
      proto$2.endOf = endOf;
      proto$2.format = format;
      proto$2.from = from;
      proto$2.fromNow = fromNow;
      proto$2.to = to;
      proto$2.toNow = toNow;
      proto$2.get = stringGet;
      proto$2.invalidAt = invalidAt;
      proto$2.isAfter = isAfter;
      proto$2.isBefore = isBefore;
      proto$2.isBetween = isBetween;
      proto$2.isSame = isSame;
      proto$2.isSameOrAfter = isSameOrAfter;
      proto$2.isSameOrBefore = isSameOrBefore;
      proto$2.isValid = isValid;
      proto$2.lang = lang;
      proto$2.locale = locale;
      proto$2.localeData = localeData;
      proto$2.max = prototypeMax;
      proto$2.min = prototypeMin;
      proto$2.parsingFlags = parsingFlags;
      proto$2.set = stringSet;
      proto$2.startOf = startOf;
      proto$2.subtract = subtract$1;
      proto$2.toArray = toArray;
      proto$2.toObject = toObject;
      proto$2.toDate = toDate;
      proto$2.toISOString = toISOString$1;
      proto$2.inspect = inspect;
      if (typeof Symbol !== "undefined" && Symbol.for != null) {
        proto$2[Symbol.for("nodejs.util.inspect.custom")] = function() {
          return "Moment<" + this.format() + ">";
        };
      }
      proto$2.toJSON = toJSON;
      proto$2.toString = toString;
      proto$2.unix = unix;
      proto$2.valueOf = valueOf$1;
      proto$2.creationData = creationData;
      proto$2.eraName = getEraName;
      proto$2.eraNarrow = getEraNarrow;
      proto$2.eraAbbr = getEraAbbr;
      proto$2.eraYear = getEraYear;
      proto$2.year = getSetYear;
      proto$2.isLeapYear = getIsLeapYear;
      proto$2.weekYear = getSetWeekYear;
      proto$2.isoWeekYear = getSetISOWeekYear;
      proto$2.quarter = proto$2.quarters = getSetQuarter;
      proto$2.month = getSetMonth;
      proto$2.daysInMonth = getDaysInMonth;
      proto$2.week = proto$2.weeks = getSetWeek;
      proto$2.isoWeek = proto$2.isoWeeks = getSetISOWeek;
      proto$2.weeksInYear = getWeeksInYear;
      proto$2.weeksInWeekYear = getWeeksInWeekYear;
      proto$2.isoWeeksInYear = getISOWeeksInYear;
      proto$2.isoWeeksInISOWeekYear = getISOWeeksInISOWeekYear;
      proto$2.date = getSetDayOfMonth;
      proto$2.day = proto$2.days = getSetDayOfWeek;
      proto$2.weekday = getSetLocaleDayOfWeek;
      proto$2.isoWeekday = getSetISODayOfWeek;
      proto$2.dayOfYear = getSetDayOfYear;
      proto$2.hour = proto$2.hours = getSetHour;
      proto$2.minute = proto$2.minutes = getSetMinute;
      proto$2.second = proto$2.seconds = getSetSecond;
      proto$2.millisecond = proto$2.milliseconds = getSetMillisecond;
      proto$2.utcOffset = getSetOffset;
      proto$2.utc = setOffsetToUTC;
      proto$2.local = setOffsetToLocal;
      proto$2.parseZone = setOffsetToParsedOffset;
      proto$2.hasAlignedHourOffset = hasAlignedHourOffset;
      proto$2.isDST = isDaylightSavingTime;
      proto$2.isLocal = isLocal;
      proto$2.isUtcOffset = isUtcOffset;
      proto$2.isUtc = isUtc;
      proto$2.isUTC = isUtc;
      proto$2.zoneAbbr = getZoneAbbr;
      proto$2.zoneName = getZoneName;
      proto$2.dates = deprecate(
        "dates accessor is deprecated. Use date instead.",
        getSetDayOfMonth
      );
      proto$2.months = deprecate(
        "months accessor is deprecated. Use month instead",
        getSetMonth
      );
      proto$2.years = deprecate(
        "years accessor is deprecated. Use year instead",
        getSetYear
      );
      proto$2.zone = deprecate(
        "moment().zone is deprecated, use moment().utcOffset instead. http://momentjs.com/guides/#/warnings/zone/",
        getSetZone
      );
      proto$2.isDSTShifted = deprecate(
        "isDSTShifted is deprecated. See http://momentjs.com/guides/#/warnings/dst-shifted/ for more information",
        isDaylightSavingTimeShifted
      );
      function createUnix(input) {
        return createLocal(input * 1e3);
      }
      function createInZone() {
        return createLocal.apply(null, arguments).parseZone();
      }
      function preParsePostFormat(string) {
        return string;
      }
      var proto$1 = Locale.prototype;
      proto$1.calendar = calendar$1;
      proto$1.longDateFormat = longDateFormat;
      proto$1.invalidDate = invalidDate;
      proto$1.ordinal = ordinal;
      proto$1.preparse = preParsePostFormat;
      proto$1.postformat = preParsePostFormat;
      proto$1.relativeTime = relativeTime$1;
      proto$1.pastFuture = pastFuture;
      proto$1.set = set;
      proto$1.eras = localeEras;
      proto$1.erasParse = localeErasParse;
      proto$1.erasConvertYear = localeErasConvertYear;
      proto$1.erasAbbrRegex = erasAbbrRegex;
      proto$1.erasNameRegex = erasNameRegex;
      proto$1.erasNarrowRegex = erasNarrowRegex;
      proto$1.months = localeMonths;
      proto$1.monthsShort = localeMonthsShort;
      proto$1.monthsParse = localeMonthsParse;
      proto$1.monthsRegex = monthsRegex;
      proto$1.monthsShortRegex = monthsShortRegex;
      proto$1.week = localeWeek;
      proto$1.firstDayOfYear = localeFirstDayOfYear;
      proto$1.firstDayOfWeek = localeFirstDayOfWeek;
      proto$1.weekdays = localeWeekdays;
      proto$1.weekdaysMin = localeWeekdaysMin;
      proto$1.weekdaysShort = localeWeekdaysShort;
      proto$1.weekdaysParse = localeWeekdaysParse;
      proto$1.weekdaysRegex = weekdaysRegex;
      proto$1.weekdaysShortRegex = weekdaysShortRegex;
      proto$1.weekdaysMinRegex = weekdaysMinRegex;
      proto$1.isPM = localeIsPM;
      proto$1.meridiem = localeMeridiem;
      function get$1(format2, index, field, setter) {
        var locale2 = getLocale(), utc = createUTC().set(setter, index);
        return locale2[field](utc, format2);
      }
      function listMonthsImpl(format2, index, field) {
        if (isNumber(format2)) {
          index = format2;
          format2 = void 0;
        }
        format2 = format2 || "";
        if (index != null) {
          return get$1(format2, index, field, "month");
        }
        var i, out = [];
        for (i = 0; i < 12; i++) {
          out[i] = get$1(format2, i, field, "month");
        }
        return out;
      }
      function listWeekdaysImpl(localeSorted, format2, index, field) {
        if (typeof localeSorted === "boolean") {
          if (isNumber(format2)) {
            index = format2;
            format2 = void 0;
          }
          format2 = format2 || "";
        } else {
          format2 = localeSorted;
          index = format2;
          localeSorted = false;
          if (isNumber(format2)) {
            index = format2;
            format2 = void 0;
          }
          format2 = format2 || "";
        }
        var locale2 = getLocale(), shift = localeSorted ? locale2._week.dow : 0, i, out = [];
        if (index != null) {
          return get$1(format2, (index + shift) % 7, field, "day");
        }
        for (i = 0; i < 7; i++) {
          out[i] = get$1(format2, (i + shift) % 7, field, "day");
        }
        return out;
      }
      function listMonths(format2, index) {
        return listMonthsImpl(format2, index, "months");
      }
      function listMonthsShort(format2, index) {
        return listMonthsImpl(format2, index, "monthsShort");
      }
      function listWeekdays(localeSorted, format2, index) {
        return listWeekdaysImpl(localeSorted, format2, index, "weekdays");
      }
      function listWeekdaysShort(localeSorted, format2, index) {
        return listWeekdaysImpl(localeSorted, format2, index, "weekdaysShort");
      }
      function listWeekdaysMin(localeSorted, format2, index) {
        return listWeekdaysImpl(localeSorted, format2, index, "weekdaysMin");
      }
      getSetGlobalLocale("en", {
        eras: [
          {
            since: "0001-01-01",
            until: Infinity,
            offset: 1,
            name: "Anno Domini",
            narrow: "AD",
            abbr: "AD"
          },
          {
            since: "0000-12-31",
            until: -Infinity,
            offset: 1,
            name: "Before Christ",
            narrow: "BC",
            abbr: "BC"
          }
        ],
        dayOfMonthOrdinalParse: /\d{1,2}(th|st|nd|rd)/,
        ordinal: function(number) {
          var b = number % 10, output = toInt(number % 100 / 10) === 1 ? "th" : b === 1 ? "st" : b === 2 ? "nd" : b === 3 ? "rd" : "th";
          return number + output;
        }
      });
      hooks.lang = deprecate(
        "moment.lang is deprecated. Use moment.locale instead.",
        getSetGlobalLocale
      );
      hooks.langData = deprecate(
        "moment.langData is deprecated. Use moment.localeData instead.",
        getLocale
      );
      var mathAbs = Math.abs;
      function abs$1() {
        var data = this._data;
        this._milliseconds = mathAbs(this._milliseconds);
        this._days = mathAbs(this._days);
        this._months = mathAbs(this._months);
        data.milliseconds = mathAbs(data.milliseconds);
        data.seconds = mathAbs(data.seconds);
        data.minutes = mathAbs(data.minutes);
        data.hours = mathAbs(data.hours);
        data.months = mathAbs(data.months);
        data.years = mathAbs(data.years);
        return this;
      }
      function addSubtract(duration, input, value, direction) {
        var other = createDuration(input, value);
        duration._milliseconds += direction * other._milliseconds;
        duration._days += direction * other._days;
        duration._months += direction * other._months;
        return duration._bubble();
      }
      function add(input, value) {
        return addSubtract(this, input, value, 1);
      }
      function subtract(input, value) {
        return addSubtract(this, input, value, -1);
      }
      function absCeil(number) {
        if (number < 0) {
          return Math.floor(number);
        } else {
          return Math.ceil(number);
        }
      }
      function bubble() {
        var milliseconds2 = this._milliseconds, days2 = this._days, months2 = this._months, data = this._data, seconds2, minutes2, hours2, years2, monthsFromDays;
        if (!(milliseconds2 >= 0 && days2 >= 0 && months2 >= 0 || milliseconds2 <= 0 && days2 <= 0 && months2 <= 0)) {
          milliseconds2 += absCeil(monthsToDays(months2) + days2) * 864e5;
          days2 = 0;
          months2 = 0;
        }
        data.milliseconds = milliseconds2 % 1e3;
        seconds2 = absFloor(milliseconds2 / 1e3);
        data.seconds = seconds2 % 60;
        minutes2 = absFloor(seconds2 / 60);
        data.minutes = minutes2 % 60;
        hours2 = absFloor(minutes2 / 60);
        data.hours = hours2 % 24;
        days2 += absFloor(hours2 / 24);
        monthsFromDays = absFloor(daysToMonths(days2));
        months2 += monthsFromDays;
        days2 -= absCeil(monthsToDays(monthsFromDays));
        years2 = absFloor(months2 / 12);
        months2 %= 12;
        data.days = days2;
        data.months = months2;
        data.years = years2;
        return this;
      }
      function daysToMonths(days2) {
        return days2 * 4800 / 146097;
      }
      function monthsToDays(months2) {
        return months2 * 146097 / 4800;
      }
      function as(units) {
        if (!this.isValid()) {
          return NaN;
        }
        var days2, months2, milliseconds2 = this._milliseconds;
        units = normalizeUnits(units);
        if (units === "month" || units === "quarter" || units === "year") {
          days2 = this._days + milliseconds2 / 864e5;
          months2 = this._months + daysToMonths(days2);
          switch (units) {
            case "month":
              return months2;
            case "quarter":
              return months2 / 3;
            case "year":
              return months2 / 12;
          }
        } else {
          days2 = this._days + Math.round(monthsToDays(this._months));
          switch (units) {
            case "week":
              return days2 / 7 + milliseconds2 / 6048e5;
            case "day":
              return days2 + milliseconds2 / 864e5;
            case "hour":
              return days2 * 24 + milliseconds2 / 36e5;
            case "minute":
              return days2 * 1440 + milliseconds2 / 6e4;
            case "second":
              return days2 * 86400 + milliseconds2 / 1e3;
            // Math.floor prevents floating point math errors here
            case "millisecond":
              return Math.floor(days2 * 864e5) + milliseconds2;
            default:
              throw new Error("Unknown unit " + units);
          }
        }
      }
      function makeAs(alias) {
        return function() {
          return this.as(alias);
        };
      }
      var asMilliseconds = makeAs("ms"), asSeconds = makeAs("s"), asMinutes = makeAs("m"), asHours = makeAs("h"), asDays = makeAs("d"), asWeeks = makeAs("w"), asMonths = makeAs("M"), asQuarters = makeAs("Q"), asYears = makeAs("y"), valueOf = asMilliseconds;
      function clone() {
        return createDuration(this);
      }
      function get(units) {
        units = normalizeUnits(units);
        return this.isValid() ? this[units + "s"]() : NaN;
      }
      function makeGetter(name) {
        return function() {
          return this.isValid() ? this._data[name] : NaN;
        };
      }
      var milliseconds = makeGetter("milliseconds"), seconds = makeGetter("seconds"), minutes = makeGetter("minutes"), hours = makeGetter("hours"), days = makeGetter("days"), months = makeGetter("months"), years = makeGetter("years");
      function weeks() {
        return absFloor(this.days() / 7);
      }
      var round = Math.round, thresholds = {
        ss: 44,
        // a few seconds to seconds
        s: 45,
        // seconds to minute
        m: 45,
        // minutes to hour
        h: 22,
        // hours to day
        d: 26,
        // days to month/week
        w: null,
        // weeks to month
        M: 11
        // months to year
      };
      function substituteTimeAgo(string, number, withoutSuffix, isFuture, locale2) {
        return relativeTimeWithoutPostformat.call(
          locale2,
          number || 1,
          !!withoutSuffix,
          string,
          isFuture
        );
      }
      function relativeTime(posNegDuration, withoutSuffix, thresholds2, locale2) {
        var duration = createDuration(posNegDuration).abs(), seconds2 = round(duration.as("s")), minutes2 = round(duration.as("m")), hours2 = round(duration.as("h")), days2 = round(duration.as("d")), months2 = round(duration.as("M")), weeks2 = round(duration.as("w")), years2 = round(duration.as("y")), a = seconds2 <= thresholds2.ss && ["s", seconds2] || seconds2 < thresholds2.s && ["ss", seconds2] || minutes2 <= 1 && ["m"] || minutes2 < thresholds2.m && ["mm", minutes2] || hours2 <= 1 && ["h"] || hours2 < thresholds2.h && ["hh", hours2] || days2 <= 1 && ["d"] || days2 < thresholds2.d && ["dd", days2];
        if (thresholds2.w != null) {
          a = a || weeks2 <= 1 && ["w"] || weeks2 < thresholds2.w && ["ww", weeks2];
        }
        a = a || months2 <= 1 && ["M"] || months2 < thresholds2.M && ["MM", months2] || years2 <= 1 && ["y"] || ["yy", years2];
        a[2] = withoutSuffix;
        a[3] = +posNegDuration > 0;
        a[4] = locale2;
        return substituteTimeAgo.apply(null, a);
      }
      function getSetRelativeTimeRounding(roundingFunction) {
        if (roundingFunction === void 0) {
          return round;
        }
        if (typeof roundingFunction === "function") {
          round = roundingFunction;
          return true;
        }
        return false;
      }
      function getSetRelativeTimeThreshold(threshold, limit) {
        if (thresholds[threshold] === void 0) {
          return false;
        }
        if (limit === void 0) {
          return thresholds[threshold];
        }
        thresholds[threshold] = limit;
        if (threshold === "s") {
          thresholds.ss = limit - 1;
        }
        return true;
      }
      function humanize(argWithSuffix, argThresholds) {
        if (!this.isValid()) {
          return this.localeData().invalidDate();
        }
        var withSuffix = false, th = thresholds, locale2, output;
        if (typeof argWithSuffix === "object") {
          argThresholds = argWithSuffix;
          argWithSuffix = false;
        }
        if (typeof argWithSuffix === "boolean") {
          withSuffix = argWithSuffix;
        }
        if (typeof argThresholds === "object") {
          th = extend(extend({}, thresholds), argThresholds || {});
          if (argThresholds.s != null && argThresholds.ss == null) {
            th.ss = argThresholds.s - 1;
          }
        }
        locale2 = this.localeData();
        output = relativeTime(this, !withSuffix, th, locale2);
        if (withSuffix) {
          output = pastFutureWithoutPostformat.call(locale2, +this, output);
        }
        return locale2.postformat(output);
      }
      var abs = Math.abs;
      function sign(x) {
        return (x > 0) - (x < 0) || +x;
      }
      function toISOString() {
        if (!this.isValid()) {
          return this.localeData().invalidDate();
        }
        var seconds2 = abs(this._milliseconds) / 1e3, days2 = abs(this._days), months2 = abs(this._months), minutes2, hours2, years2, s, total = this.asSeconds(), totalSign, ymSign, daysSign, hmsSign;
        if (!total) {
          return "P0D";
        }
        minutes2 = absFloor(seconds2 / 60);
        hours2 = absFloor(minutes2 / 60);
        seconds2 %= 60;
        minutes2 %= 60;
        years2 = absFloor(months2 / 12);
        months2 %= 12;
        s = seconds2 ? seconds2.toFixed(3).replace(/\.?0+$/, "") : "";
        totalSign = total < 0 ? "-" : "";
        ymSign = sign(this._months) !== sign(total) ? "-" : "";
        daysSign = sign(this._days) !== sign(total) ? "-" : "";
        hmsSign = sign(this._milliseconds) !== sign(total) ? "-" : "";
        return totalSign + "P" + (years2 ? ymSign + years2 + "Y" : "") + (months2 ? ymSign + months2 + "M" : "") + (days2 ? daysSign + days2 + "D" : "") + (hours2 || minutes2 || seconds2 ? "T" : "") + (hours2 ? hmsSign + hours2 + "H" : "") + (minutes2 ? hmsSign + minutes2 + "M" : "") + (seconds2 ? hmsSign + s + "S" : "");
      }
      var proto = Duration.prototype;
      proto.isValid = isValid$1;
      proto.abs = abs$1;
      proto.add = add;
      proto.subtract = subtract;
      proto.as = as;
      proto.asMilliseconds = asMilliseconds;
      proto.asSeconds = asSeconds;
      proto.asMinutes = asMinutes;
      proto.asHours = asHours;
      proto.asDays = asDays;
      proto.asWeeks = asWeeks;
      proto.asMonths = asMonths;
      proto.asQuarters = asQuarters;
      proto.asYears = asYears;
      proto.valueOf = valueOf;
      proto._bubble = bubble;
      proto.clone = clone;
      proto.get = get;
      proto.milliseconds = milliseconds;
      proto.seconds = seconds;
      proto.minutes = minutes;
      proto.hours = hours;
      proto.days = days;
      proto.weeks = weeks;
      proto.months = months;
      proto.years = years;
      proto.humanize = humanize;
      proto.toISOString = toISOString;
      proto.toString = toISOString;
      proto.toJSON = toISOString;
      proto.locale = locale;
      proto.localeData = localeData;
      proto.toIsoString = deprecate(
        "toIsoString() is deprecated. Please use toISOString() instead (notice the capitals)",
        toISOString
      );
      proto.lang = lang;
      addFormatToken("X", 0, 0, "unix");
      addFormatToken("x", 0, 0, "valueOf");
      addRegexToken("x", matchSigned);
      addRegexToken("X", matchTimestamp);
      addParseToken("X", function(input, array, config) {
        config._d = new Date(parseFloat(input) * 1e3);
      });
      addParseToken("x", function(input, array, config) {
        config._d = new Date(toInt(input));
      });
      hooks.version = "2.31.0";
      setHookCallback(createLocal);
      hooks.fn = proto$2;
      hooks.min = min;
      hooks.max = max;
      hooks.now = now;
      hooks.utc = createUTC;
      hooks.unix = createUnix;
      hooks.months = listMonths;
      hooks.isDate = isDate;
      hooks.locale = getSetGlobalLocale;
      hooks.invalid = createInvalid$1;
      hooks.duration = createDuration;
      hooks.isMoment = isMoment;
      hooks.weekdays = listWeekdays;
      hooks.parseZone = createInZone;
      hooks.localeData = getLocale;
      hooks.isDuration = isDuration;
      hooks.monthsShort = listMonthsShort;
      hooks.weekdaysMin = listWeekdaysMin;
      hooks.defineLocale = defineLocale;
      hooks.updateLocale = updateLocale;
      hooks.locales = listLocales;
      hooks.weekdaysShort = listWeekdaysShort;
      hooks.normalizeUnits = normalizeUnits;
      hooks.relativeTimeRounding = getSetRelativeTimeRounding;
      hooks.relativeTimeThreshold = getSetRelativeTimeThreshold;
      hooks.calendarFormat = getCalendarFormat;
      hooks.prototype = proto$2;
      hooks.HTML5_FMT = {
        DATETIME_LOCAL: "YYYY-MM-DDTHH:mm",
        // <input type="datetime-local" />
        DATETIME_LOCAL_SECONDS: "YYYY-MM-DDTHH:mm:ss",
        // <input type="datetime-local" step="1" />
        DATETIME_LOCAL_MS: "YYYY-MM-DDTHH:mm:ss.SSS",
        // <input type="datetime-local" step="0.001" />
        DATE: "YYYY-MM-DD",
        // <input type="date" />
        TIME: "HH:mm",
        // <input type="time" />
        TIME_SECONDS: "HH:mm:ss",
        // <input type="time" step="1" />
        TIME_MS: "HH:mm:ss.SSS",
        // <input type="time" step="0.001" />
        WEEK: "GGGG-[W]WW",
        // <input type="week" />
        MONTH: "YYYY-MM"
        // <input type="month" />
      };
      return hooks;
    }));
  }
});

// test/stubs/obsidian.ts
async function requestUrl(options) {
  const handler = globalThis.__requestUrl;
  if (!handler) {
    throw new Error("Test requestUrl handler is not installed");
  }
  return handler(options);
}
var TFile = class {
  constructor(path) {
    this.path = path;
    this.name = path.split("/").pop() ?? path;
    const dot = this.name.lastIndexOf(".");
    this.basename = dot > 0 ? this.name.slice(0, dot) : this.name;
    this.extension = dot > 0 ? this.name.slice(dot + 1) : "";
  }
};
var TFolder = class {
  constructor(path) {
    this.path = path;
  }
  isRoot() {
    return this.path === "/" || this.path === "";
  }
};
var Notice = class _Notice {
  constructor(message, duration) {
    this.hidden = false;
    this.message = message;
    this.duration = duration;
    _Notice.instances.push(this);
  }
  static {
    this.instances = [];
  }
  setMessage(message) {
    this.message = message;
    return this;
  }
  hide() {
    this.hidden = true;
  }
};
var Plugin = class {
  constructor(app, manifest) {
    this.app = app;
    this.manifest = manifest;
  }
  addSettingTab() {
  }
  addCommand() {
  }
  registerEvent() {
  }
  register() {
  }
  async loadData() {
    return null;
  }
  async saveData() {
  }
};
var PluginSettingTab = class {
  constructor(app, plugin) {
    this.app = app;
    this.plugin = plugin;
  }
};
var Setting = class {
  setName() {
    return this;
  }
  setDesc() {
    return this;
  }
  addText() {
    return this;
  }
  addButton() {
    return this;
  }
  addToggle() {
    return this;
  }
  addSlider() {
    return this;
  }
  addExtraButton() {
    return this;
  }
};
var Modal = class {
  constructor(app) {
    this.contentEl = null;
    this.app = app;
  }
  open() {
  }
  close() {
  }
};
var AbstractInputSuggest = class {
  constructor(app) {
    this.limit = 100;
    this.app = app;
  }
  setValue() {
  }
  close() {
  }
};
function normalizePath(path) {
  if (path === "/") {
    return "/";
  }
  return path.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
}

// src/core/weatherCodes.ts
var WEATHER_CODES = {
  0: "\u6674",
  1: "\u5927\u90E8\u6674",
  2: "\u591A\u4E91",
  3: "\u9634",
  45: "\u96FE",
  48: "\u96FE\u51C7",
  51: "\u5C0F\u6BDB\u6BDB\u96E8",
  53: "\u6BDB\u6BDB\u96E8",
  55: "\u5927\u6BDB\u6BDB\u96E8",
  56: "\u51BB\u6BDB\u6BDB\u96E8",
  57: "\u5F3A\u51BB\u6BDB\u6BDB\u96E8",
  61: "\u5C0F\u96E8",
  63: "\u4E2D\u96E8",
  65: "\u5927\u96E8",
  66: "\u51BB\u96E8",
  67: "\u5F3A\u51BB\u96E8",
  71: "\u5C0F\u96EA",
  73: "\u4E2D\u96EA",
  75: "\u5927\u96EA",
  77: "\u96EA\u7C92",
  80: "\u5C0F\u9635\u96E8",
  81: "\u4E2D\u9635\u96E8",
  82: "\u5927\u9635\u96E8",
  85: "\u5C0F\u9635\u96EA",
  86: "\u5927\u9635\u96EA",
  95: "\u96F7\u96E8",
  96: "\u96F7\u96E8\u4F34\u5C0F\u51B0\u96F9",
  99: "\u96F7\u96E8\u4F34\u5927\u51B0\u96F9"
};
function describeWeatherCode(code) {
  return WEATHER_CODES[code] ?? `\u5929\u6C14\u7801${code}`;
}

// src/types.ts
var CITY_PROVIDER = "open-meteo-geocoding";
var POLLUTANT_KEYS = [
  "pm2_5",
  "pm10",
  "sulphur_dioxide",
  "nitrogen_dioxide",
  "carbon_monoxide",
  "ozone"
];

// src/api/requestQueue.ts
var RequestQueueError = class extends Error {
  constructor(kind, message, cause) {
    super(message);
    this.name = "RequestQueueError";
    this.kind = kind;
    this.cause = cause;
  }
};
var CANCELLED_MESSAGE = "\u8BF7\u6C42\u5DF2\u53D6\u6D88\uFF08\u4EC5\u53D6\u6D88\u903B\u8F91\u4EFB\u52A1\uFF0C\u5E95\u5C42\u7F51\u7EDC\u8BF7\u6C42\u65E0\u6CD5\u4E2D\u6B62\uFF09";
var HTTP_DATE = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/;
function parseRetryAfter(value, now) {
  if (typeof value !== "string") {
    return void 0;
  }
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed) * 1e3;
  }
  if (!HTTP_DATE.test(trimmed)) {
    return void 0;
  }
  const timestamp = Date.parse(trimmed);
  return Number.isFinite(timestamp) ? Math.max(0, timestamp - now) : void 0;
}
function defaultScheduler() {
  return {
    setTimeout(fn, ms) {
      if (typeof window !== "undefined" && typeof window.setTimeout === "function") {
        return window.setTimeout(fn, ms);
      }
      return setTimeout(fn, ms);
    },
    clearTimeout(handle) {
      if (typeof window !== "undefined" && typeof window.clearTimeout === "function") {
        window.clearTimeout(handle);
        return;
      }
      clearTimeout(handle);
    },
    now() {
      if (typeof window !== "undefined" && window.moment) {
        return window.moment().valueOf();
      }
      return Date.now();
    }
  };
}
function integerAtLeast(value, fallback, minimum) {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(minimum, Math.floor(value)) : fallback;
}
function numberAtLeast(value, fallback, minimum) {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(minimum, value) : fallback;
}
function resolveOptions(partial, base) {
  const fallback = base ?? {
    maxConcurrency: 2,
    maxAttempts: 4,
    baseBackoffMs: 500,
    maxBackoffMs: 8e3,
    jitterRatio: 0.25,
    maxRetryAfterMs: 3e5,
    cacheTtlMs: 3e5,
    cacheMaxEntries: 64,
    circuitFailureThreshold: 5,
    circuitCooldownMs: 3e4,
    minIntervalMs: 0,
    random: Math.random,
    scheduler: defaultScheduler()
  };
  const read = (key) => partial[key] ?? fallback[key];
  return {
    maxConcurrency: integerAtLeast(partial.maxConcurrency, fallback.maxConcurrency, 1),
    maxAttempts: integerAtLeast(partial.maxAttempts, fallback.maxAttempts, 1),
    baseBackoffMs: numberAtLeast(partial.baseBackoffMs, fallback.baseBackoffMs, 0),
    maxBackoffMs: numberAtLeast(partial.maxBackoffMs, fallback.maxBackoffMs, 0),
    jitterRatio: partial.jitterRatio === void 0 ? fallback.jitterRatio : Math.min(1, Math.max(0, partial.jitterRatio)),
    maxRetryAfterMs: numberAtLeast(
      partial.maxRetryAfterMs,
      fallback.maxRetryAfterMs,
      0
    ),
    cacheTtlMs: numberAtLeast(partial.cacheTtlMs, fallback.cacheTtlMs, 0),
    cacheMaxEntries: integerAtLeast(
      partial.cacheMaxEntries,
      fallback.cacheMaxEntries,
      1
    ),
    circuitFailureThreshold: integerAtLeast(
      partial.circuitFailureThreshold,
      fallback.circuitFailureThreshold,
      0
    ),
    circuitCooldownMs: numberAtLeast(
      partial.circuitCooldownMs,
      fallback.circuitCooldownMs,
      0
    ),
    minIntervalMs: numberAtLeast(partial.minIntervalMs, fallback.minIntervalMs, 0),
    random: read("random"),
    scheduler: read("scheduler")
  };
}
var RequestQueue = class {
  constructor(options = {}) {
    this.cache = /* @__PURE__ */ new Map();
    this.inFlight = /* @__PURE__ */ new Map();
    this.waiting = [];
    this.active = 0;
    this.consecutiveFailures = 0;
    this.circuit = "closed";
    this.openUntil = 0;
    this.halfOpenActive = 0;
    this.quotaPauseUntil = 0;
    this.nextDispatchAt = 0;
    this.pumping = false;
    this.stats = {
      dispatches: 0,
      retries: 0,
      failures: 0,
      circuitOpens: 0
    };
    this.options = resolveOptions(options);
  }
  configure(options) {
    this.options = resolveOptions(options, this.options);
  }
  /** 清空缓存、排队任务与熔断状态，但保留配置。 */
  resetState() {
    if (this.pumpTimer !== void 0) {
      this.options.scheduler.clearTimeout(this.pumpTimer);
      this.pumpTimer = void 0;
    }
    this.pumpTimerAt = void 0;
    this.cache.clear();
    this.waiting.length = 0;
    this.inFlight.clear();
    this.active = 0;
    this.consecutiveFailures = 0;
    this.circuit = "closed";
    this.openUntil = 0;
    this.halfOpenActive = 0;
    this.quotaPauseUntil = 0;
    this.nextDispatchAt = 0;
    this.stats.dispatches = 0;
    this.stats.retries = 0;
    this.stats.failures = 0;
    this.stats.circuitOpens = 0;
  }
  getStats() {
    return { ...this.stats };
  }
  /** 恢复默认配置并清空状态。 */
  reset() {
    this.options = resolveOptions({});
    this.resetState();
  }
  run(key, createAttempt, options = {}) {
    const cached = this.readCache(key);
    if (cached.hit) {
      return Promise.resolve(cached.value);
    }
    const signal = options.signal;
    if (signal?.aborted) {
      return Promise.reject(new RequestQueueError("cancelled", CANCELLED_MESSAGE));
    }
    if (this.circuit === "open") {
      if (this.options.scheduler.now() < this.openUntil) {
        return Promise.reject(
          new RequestQueueError("circuit-open", "\u8BF7\u6C42\u961F\u5217\u5DF2\u7194\u65AD\uFF0C\u6682\u65F6\u62D2\u7EDD\u65B0\u8BF7\u6C42")
        );
      }
      this.circuit = "half-open";
      this.halfOpenActive = 0;
    }
    let job = this.inFlight.get(key);
    if (!job) {
      job = {
        key,
        createAttempt,
        classify: options.classify ?? (() => ({ retry: false })),
        annotateFailure: options.annotateFailure,
        waiters: [],
        attempts: 0,
        readyAt: this.options.scheduler.now(),
        done: false,
        active: false,
        halfOpenProbe: false,
        cacheable: options.cacheable !== false
      };
      this.inFlight.set(key, job);
      this.waiting.push(job);
    }
    const target = job;
    const promise = new Promise((resolve, reject) => {
      const waiter = {
        resolve,
        reject,
        signal,
        settled: false
      };
      if (signal?.addEventListener) {
        waiter.onAbort = () => this.abortWaiter(target, waiter);
        signal.addEventListener("abort", waiter.onAbort);
      }
      target.waiters.push(waiter);
    });
    this.pump();
    return promise;
  }
  abortWaiter(job, waiter) {
    if (waiter.settled) {
      return;
    }
    waiter.settled = true;
    this.removeAbortListener(waiter);
    const index = job.waiters.indexOf(waiter);
    if (index >= 0) {
      job.waiters.splice(index, 1);
    }
    waiter.reject(new RequestQueueError("cancelled", CANCELLED_MESSAGE));
    if (job.waiters.length === 0) {
      this.cancelJob(job);
    }
  }
  cancelJob(job) {
    if (job.done) {
      return;
    }
    job.done = true;
    if (this.inFlight.get(job.key) === job) {
      this.inFlight.delete(job.key);
    }
    if (!job.active) {
      const index = this.waiting.indexOf(job);
      if (index >= 0) {
        this.waiting.splice(index, 1);
      }
      this.pump();
    }
  }
  pump() {
    if (this.pumping) {
      return;
    }
    this.pumping = true;
    try {
      for (; ; ) {
        const now = this.now();
        this.pruneCancelled();
        if (this.circuit === "open") {
          if (now < this.openUntil) {
            this.schedulePumpAt(this.openUntil);
            return;
          }
          this.circuit = "half-open";
          this.halfOpenActive = 0;
        }
        if (this.circuit === "half-open" && this.halfOpenActive > 0) {
          return;
        }
        const limit = this.circuit === "half-open" ? 1 : Math.max(1, this.options.maxConcurrency);
        if (this.active >= limit) {
          return;
        }
        if (now < this.quotaPauseUntil) {
          this.schedulePumpAt(this.quotaPauseUntil);
          return;
        }
        if (this.nextDispatchAt > now) {
          this.schedulePumpAt(this.nextDispatchAt);
          return;
        }
        const index = this.waiting.findIndex((job2) => job2.readyAt <= now);
        if (index < 0) {
          let earliest;
          for (const job2 of this.waiting) {
            if (earliest === void 0 || job2.readyAt < earliest) {
              earliest = job2.readyAt;
            }
          }
          if (earliest !== void 0) {
            this.schedulePumpAt(earliest);
          }
          return;
        }
        const [job] = this.waiting.splice(index, 1);
        this.startJob(job);
      }
    } finally {
      this.pumping = false;
    }
  }
  startJob(job) {
    job.active = true;
    job.halfOpenProbe = this.circuit === "half-open";
    this.stats.dispatches++;
    this.active++;
    if (job.halfOpenProbe) {
      this.halfOpenActive++;
    }
    if (this.options.minIntervalMs > 0) {
      this.nextDispatchAt = this.now() + this.options.minIntervalMs;
    }
    void this.executeAttempt(job);
  }
  async executeAttempt(job) {
    job.attempts++;
    let attempt;
    try {
      attempt = job.createAttempt();
    } catch (error) {
      await this.handleFailure(job, error, Promise.resolve());
      return;
    }
    const settled = attempt.settled ?? attempt.result.then(() => void 0, () => void 0);
    let value;
    try {
      value = await attempt.result;
    } catch (error) {
      await this.handleFailure(job, error, settled);
      return;
    }
    await settled;
    this.finishSuccess(job, value);
  }
  async handleFailure(job, error, settled) {
    const decision = this.classify(job, error);
    const now = this.now();
    if (decision.pauseQuota) {
      const headerDelay = parseRetryAfter(decision.retryAfter, now);
      if (headerDelay !== void 0) {
        this.quotaPauseUntil = Math.max(
          this.quotaPauseUntil,
          now + Math.min(headerDelay, this.options.maxRetryAfterMs)
        );
      }
    }
    const retryable = decision.retry && job.attempts < this.options.maxAttempts && !job.done && job.waiters.length > 0;
    if (!retryable) {
      this.finishFailure(job, error, decision);
      await settled;
      this.releaseSlot(job);
      this.pump();
      return;
    }
    const delay = this.retryDelay(decision, job.attempts, now);
    this.stats.retries++;
    await settled;
    this.releaseSlot(job);
    if (job.done || job.waiters.length === 0) {
      if (this.inFlight.get(job.key) === job) {
        this.inFlight.delete(job.key);
      }
      this.pump();
      return;
    }
    job.active = false;
    job.readyAt = this.now() + delay;
    this.waiting.push(job);
    this.schedulePumpAt(job.readyAt);
    this.pump();
  }
  finishSuccess(job, value) {
    if (job.done) {
      this.releaseSlot(job);
      this.pump();
      return;
    }
    job.done = true;
    if (this.inFlight.get(job.key) === job) {
      this.inFlight.delete(job.key);
    }
    this.consecutiveFailures = 0;
    if (this.circuit === "half-open") {
      this.circuit = "closed";
    }
    if (job.cacheable) {
      this.writeCache(job.key, value);
    }
    const waiters = job.waiters.splice(0);
    for (const waiter of waiters) {
      if (waiter.settled) {
        continue;
      }
      waiter.settled = true;
      this.removeAbortListener(waiter);
      waiter.resolve(value);
    }
    this.releaseSlot(job);
    this.pump();
  }
  finishFailure(job, error, decision) {
    if (job.done) {
      return;
    }
    job.done = true;
    if (this.inFlight.get(job.key) === job) {
      this.inFlight.delete(job.key);
    }
    this.stats.failures++;
    job.annotateFailure?.(error, job.attempts);
    if (decision.countCircuit) {
      this.recordCircuitFailure();
    }
    const waiters = job.waiters.splice(0);
    for (const waiter of waiters) {
      if (waiter.settled) {
        continue;
      }
      waiter.settled = true;
      this.removeAbortListener(waiter);
      waiter.reject(error);
    }
  }
  recordCircuitFailure() {
    this.consecutiveFailures++;
    const threshold = this.options.circuitFailureThreshold;
    if (this.circuit === "half-open" || threshold > 0 && this.consecutiveFailures >= threshold) {
      this.openCircuit();
    }
  }
  openCircuit() {
    this.stats.circuitOpens++;
    this.circuit = "open";
    this.openUntil = this.now() + this.options.circuitCooldownMs;
    this.halfOpenActive = 0;
    this.rejectQueuedForCircuit();
  }
  rejectQueuedForCircuit() {
    const queued = this.waiting.splice(0);
    for (const job of queued) {
      if (job.done) {
        continue;
      }
      job.done = true;
      if (this.inFlight.get(job.key) === job) {
        this.inFlight.delete(job.key);
      }
      for (const waiter of job.waiters.splice(0)) {
        if (waiter.settled) {
          continue;
        }
        waiter.settled = true;
        this.removeAbortListener(waiter);
        waiter.reject(
          new RequestQueueError("circuit-open", "\u8BF7\u6C42\u961F\u5217\u5DF2\u7194\u65AD\uFF0C\u6682\u65F6\u62D2\u7EDD\u65B0\u8BF7\u6C42")
        );
      }
    }
  }
  releaseSlot(job) {
    job.active = false;
    this.active = Math.max(0, this.active - 1);
    if (job.halfOpenProbe) {
      job.halfOpenProbe = false;
      this.halfOpenActive = Math.max(0, this.halfOpenActive - 1);
    }
  }
  classify(job, error) {
    try {
      return job.classify(error) ?? { retry: false };
    } catch {
      return { retry: false };
    }
  }
  retryDelay(decision, attempt, now) {
    const headerDelay = parseRetryAfter(decision.retryAfter, now);
    if (headerDelay !== void 0) {
      return Math.min(headerDelay, this.options.maxRetryAfterMs);
    }
    const exponential = Math.min(
      this.options.baseBackoffMs * 2 ** (attempt - 1),
      this.options.maxBackoffMs
    );
    const jitter = this.options.jitterRatio > 0 ? exponential * this.options.jitterRatio * this.options.random() : 0;
    return Math.min(exponential + jitter, this.options.maxBackoffMs);
  }
  removeAbortListener(waiter) {
    if (waiter.signal?.removeEventListener && waiter.onAbort) {
      waiter.signal.removeEventListener("abort", waiter.onAbort);
    }
    waiter.onAbort = void 0;
  }
  pruneCancelled() {
    for (let index = this.waiting.length - 1; index >= 0; index--) {
      if (this.waiting[index].done) {
        this.waiting.splice(index, 1);
      }
    }
  }
  readCache(key) {
    const entry = this.cache.get(key);
    if (!entry) {
      return { hit: false };
    }
    if (entry.expiresAt <= this.now()) {
      this.cache.delete(key);
      return { hit: false };
    }
    this.cache.delete(key);
    this.cache.set(key, entry);
    return { hit: true, value: entry.value };
  }
  writeCache(key, value) {
    if (this.options.cacheTtlMs <= 0) {
      return;
    }
    this.cache.delete(key);
    this.cache.set(key, {
      value,
      expiresAt: this.now() + this.options.cacheTtlMs
    });
    while (this.cache.size > this.options.cacheMaxEntries) {
      const oldest = this.cache.keys().next().value;
      if (oldest === void 0) {
        break;
      }
      this.cache.delete(oldest);
    }
  }
  schedulePumpAt(at) {
    if (this.pumpTimerAt !== void 0 && this.pumpTimerAt <= at) {
      return;
    }
    if (this.pumpTimer !== void 0) {
      this.options.scheduler.clearTimeout(this.pumpTimer);
    }
    this.pumpTimerAt = at;
    this.pumpTimer = this.options.scheduler.setTimeout(() => {
      this.pumpTimer = void 0;
      this.pumpTimerAt = void 0;
      this.pump();
    }, Math.max(0, at - this.now()));
  }
  now() {
    return this.options.scheduler.now();
  }
};
var defaultRequestQueue = new RequestQueue();
function configureRequestQueue(options) {
  defaultRequestQueue.configure(options);
}
function resetRequestQueue() {
  defaultRequestQueue.reset();
}

// src/api/openMeteo.ts
var GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";
var FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
var ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive";
var AIR_QUALITY_URL = "https://air-quality-api.open-meteo.com/v1/air-quality";
var REQUEST_TIMEOUT_MS = 15e3;
var DAY_MS = 864e5;
var WEATHER_FORECAST_DAYS = 16;
var AIR_QUALITY_FORECAST_DAYS = 7;
var FORECAST_PAST_DAYS = 5;
var FIRST_ARCHIVE_DATE = "1940-01-01";
var FIRST_AIR_QUALITY_DATE = "2013-01-01";
var OpenMeteoError = class extends Error {
  constructor(kind, message, status, retryAfter) {
    super(message);
    this.kind = kind;
    this.status = status;
    this.retryAfter = retryAfter;
    /** Number of HTTP attempts made before this error was reported. */
    this.attempts = 1;
    this.name = "OpenMeteoError";
  }
};
function invalidResponse(detail) {
  throw new OpenMeteoError("invalid-response", `Open-Meteo \u54CD\u5E94\u65E0\u6548\uFF08${detail}\uFF09`);
}
function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function objectField(value, label) {
  if (!isObject(value)) {
    return invalidResponse(label);
  }
  return value;
}
function numericRange(value, min, max) {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}
function hasCoordinates(latitude, longitude) {
  return numericRange(latitude, -90, 90) && numericRange(longitude, -180, 180);
}
function formatterFor(timezone) {
  if (typeof timezone !== "string" || !timezone || timezone.trim() !== timezone || /^[+-]/.test(timezone)) {
    return void 0;
  }
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23"
    });
  } catch {
    return void 0;
  }
}
function dateStamp(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NaN;
  }
  const timestamp = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === date ? timestamp : NaN;
}
function wallClock(formatter, timestamp) {
  const parts = new Map(formatter.formatToParts(timestamp).map(({ type, value }) => [type, value]));
  return Date.parse(
    `${parts.get("year")}-${parts.get("month")}-${parts.get("day")}T${parts.get("hour")}:${parts.get("minute")}:${parts.get("second")}Z`
  );
}
function offsetAt(formatter, timestamp) {
  const wholeSecond = Math.floor(timestamp / 1e3);
  return wallClock(formatter, wholeSecond * 1e3) / 1e3 - wholeSecond;
}
function localDate(location, date) {
  const zone = formatterFor(location.timezone);
  const day = dateStamp(date);
  if (!zone || !hasCoordinates(location.lat, location.lon) || !Number.isFinite(day)) {
    throw new OpenMeteoError("invalid-input", "\u65E5\u671F\u3001\u5730\u70B9\u5750\u6807\u6216\u65F6\u533A\u65E0\u6548");
  }
  const now = window.moment().valueOf();
  return {
    day,
    today: Math.floor(wallClock(zone, now) / DAY_MS) * DAY_MS,
    utcToday: Math.floor(now / DAY_MS) * DAY_MS,
    zone
  };
}
function checkDateRange(date, firstDate, forecastDays, label) {
  const latestToday = Math.min(date.today, date.utcToday);
  if (date.day < dateStamp(firstDate) || date.day > latestToday + (forecastDays - 1) * DAY_MS) {
    throw new OpenMeteoError("date-out-of-range", `\u8D85\u51FA${label}\u65E5\u671F\u8303\u56F4`);
  }
}
var MAX_LOCAL_OFFSET_HOURS = 14;
function earliestLocalMidnight(zone, day) {
  let earliest;
  for (let hours = -MAX_LOCAL_OFFSET_HOURS; hours <= MAX_LOCAL_OFFSET_HOURS; hours++) {
    const offset = hours * 3600;
    const candidate = day - offset * 1e3;
    if (wallClock(zone, candidate) === day && offsetAt(zone, candidate) === offset && (earliest === void 0 || candidate < earliest)) {
      earliest = candidate;
    }
  }
  return earliest;
}
var MAX_LOCAL_DAY_MS = 26 * 36e5;
function localDayEnd(zone, day, start) {
  const nextDate = day + DAY_MS;
  let inside = Math.floor(start / 1e3);
  let outside = inside + MAX_LOCAL_DAY_MS / 1e3;
  if (wallClock(zone, outside * 1e3) < nextDate) {
    return void 0;
  }
  while (outside - inside > 1) {
    const middle = Math.floor((inside + outside) / 2);
    if (wallClock(zone, middle * 1e3) < nextDate) {
      inside = middle;
    } else {
      outside = middle;
    }
  }
  return outside * 1e3;
}
function localDayOffset({ day, zone }) {
  const start = earliestLocalMidnight(zone, day);
  const end = start === void 0 ? void 0 : localDayEnd(zone, day, start);
  if (start === void 0 || end === void 0 || end - start !== DAY_MS) {
    throw new OpenMeteoError("unsupported-local-time", "\u65E0\u6CD5\u6838\u5B9E\u8BE5\u65E5\u671F\u7684\u5F53\u5730\u65E5\u754C");
  }
  const offset = offsetAt(zone, start);
  if (!Number.isFinite(offset) || offset % 3600 !== 0) {
    throw new OpenMeteoError("unsupported-local-time", "\u65E0\u6CD5\u6838\u5B9E\u8BE5\u65E5\u671F\u7684\u5F53\u5730\u65E5\u754C");
  }
  for (let timestamp = start; timestamp < end; timestamp += 36e5) {
    if (offsetAt(zone, timestamp) !== offset) {
      throw new OpenMeteoError("unsupported-local-time", "\u65E0\u6CD5\u6838\u5B9E\u8BE5\u65E5\u671F\u7684\u5F53\u5730\u65E5\u754C");
    }
  }
  return offset;
}
function isDateBeyondAllForecastGateways(dateISO) {
  const day = dateStamp(dateISO);
  if (!Number.isFinite(day)) {
    return false;
  }
  const utcToday = Math.floor(window.moment().valueOf() / DAY_MS) * DAY_MS;
  const latestForecastDay = utcToday + (WEATHER_FORECAST_DAYS - 1) * DAY_MS;
  return day < dateStamp(FIRST_ARCHIVE_DATE) || day > latestForecastDay;
}
function withTimeout(promise, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new OpenMeteoError("timeout", `\u8BF7\u6C42\u8D85\u65F6\uFF08${Math.round(timeoutMs / 1e3)} \u79D2\uFF09`));
    }, timeoutMs);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timer);
        reject(error);
      }
    );
  });
}
function httpError(status, headers) {
  const header = isObject(headers) ? Object.entries(headers).find(([name]) => name.toLowerCase() === "retry-after")?.[1] : void 0;
  const value = typeof header === "string" ? header.trim() : "";
  const retryAfter = /^\d+$/.test(value) || /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value) ? value : void 0;
  return new OpenMeteoError("http", `\u8BF7\u6C42\u5931\u8D25\uFF08HTTP ${status}\uFF09`, status, retryAfter);
}
function requestUrlFor(url, params) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    query.set(key, String(value));
  }
  return `${url}?${query.toString()}`;
}
function responseJson(response) {
  if (!numericRange(response.status, 100, 599) || !Number.isInteger(response.status)) {
    return invalidResponse("HTTP \u72B6\u6001");
  }
  if (response.status < 200 || response.status >= 300) {
    throw httpError(response.status, response.headers);
  }
  let json;
  try {
    json = response.json;
  } catch {
    return invalidResponse("JSON");
  }
  const data = objectField(json, "JSON \u5BF9\u8C61");
  if (data.error !== void 0 && typeof data.error !== "boolean") {
    return invalidResponse("\u9519\u8BEF\u6807\u8BB0");
  }
  if (data.error === true) {
    return invalidResponse(typeof data.reason === "string" ? "\u8FD4\u56DE\u9519\u8BEF" : "\u9519\u8BEF\u683C\u5F0F");
  }
  return data;
}
function networkAttempt(url, params, parse) {
  let started;
  try {
    started = Promise.resolve(
      requestUrl({ url: requestUrlFor(url, params), method: "GET", throw: false })
    );
  } catch (error) {
    started = Promise.reject(error);
  }
  const network = started.catch((error) => {
    if (error instanceof OpenMeteoError) {
      throw error;
    }
    if (isObject(error) && numericRange(error.status, 100, 599) && Number.isInteger(error.status)) {
      throw httpError(error.status, error.headers);
    }
    throw new OpenMeteoError("network", "\u65E0\u6CD5\u8FDE\u63A5 Open-Meteo");
  });
  const settled = network.then(() => void 0, () => void 0);
  const result = withTimeout(network, REQUEST_TIMEOUT_MS).then(responseJson).then(parse);
  return { result, settled };
}
function classifyRequestError(error) {
  if (!(error instanceof OpenMeteoError)) {
    return { retry: false };
  }
  if (error.kind === "network") {
    return { retry: true, countCircuit: true };
  }
  if (error.kind === "timeout") {
    return { retry: false, countCircuit: true };
  }
  if (error.kind !== "http" || error.status === void 0) {
    return { retry: false };
  }
  if (error.status === 429) {
    return { retry: true, retryAfter: error.retryAfter, pauseQuota: true };
  }
  if (error.status >= 500 && error.status <= 599) {
    return { retry: true, retryAfter: error.retryAfter, countCircuit: true };
  }
  return { retry: false };
}
async function requestJson(url, params, parse, options = {}) {
  try {
    return await defaultRequestQueue.run(
      requestUrlFor(url, params),
      () => networkAttempt(url, params, parse),
      {
        signal: options.signal,
        classify: classifyRequestError,
        annotateFailure: (error, attempts) => {
          if (error instanceof OpenMeteoError) {
            error.attempts = attempts;
          }
        }
      }
    );
  } catch (error) {
    if (error instanceof RequestQueueError) {
      if (error.kind === "cancelled") {
        throw new OpenMeteoError(
          "cancelled",
          "\u8BF7\u6C42\u5DF2\u53D6\u6D88\uFF08\u4EC5\u53D6\u6D88\u903B\u8F91\u4EFB\u52A1\uFF0C\u5E95\u5C42\u7F51\u7EDC\u8BF7\u6C42\u65E0\u6CD5\u4E2D\u6B62\uFF09"
        );
      }
      if (error.kind === "circuit-open") {
        throw new OpenMeteoError("circuit-open", "Open-Meteo \u8BF7\u6C42\u8FDE\u7EED\u5931\u8D25\uFF0C\u6682\u65F6\u7194\u65AD");
      }
    }
    throw error;
  }
}
function validateResponseLocation(data, date, offset) {
  const timezone = formatterFor(data.timezone);
  if (!hasCoordinates(data.latitude, data.longitude) || !timezone || !numericRange(data.utc_offset_seconds, -50400, 50400) || !Number.isInteger(data.utc_offset_seconds)) {
    invalidResponse("\u5750\u6807\u3001\u65F6\u533A\u6216\u504F\u79FB");
  }
  if (data.utc_offset_seconds !== offset || timezone.resolvedOptions().timeZone !== date.zone.resolvedOptions().timeZone) {
    throw new OpenMeteoError("unsupported-local-time", "\u54CD\u5E94\u65F6\u533A\u6216\u504F\u79FB\u4E0E\u6240\u8BF7\u6C42\u5F53\u5730\u65E5\u671F\u4E0D\u4E00\u81F4");
  }
}
async function geocodeCity(name, options = {}) {
  return requestJson(
    GEOCODING_URL,
    { name, count: 5, language: "zh", format: "json" },
    (data) => {
      if (data.results === void 0) {
        return [];
      }
      if (!Array.isArray(data.results)) {
        return invalidResponse("\u5730\u7406\u7F16\u7801\u7ED3\u679C\u5217\u8868");
      }
      const candidates = [];
      for (const entry of data.results) {
        const result = objectField(entry, "\u5730\u7406\u7F16\u7801\u5019\u9009");
        const { id, name: name2, latitude, longitude, timezone, admin1, country } = result;
        if (typeof id !== "number" || !Number.isInteger(id) || id < 1 || typeof name2 !== "string" || !name2.trim() || !numericRange(latitude, -90, 90) || !numericRange(longitude, -180, 180) || admin1 !== void 0 && typeof admin1 !== "string" || country !== void 0 && typeof country !== "string") {
          return invalidResponse("\u5730\u7406\u7F16\u7801\u5019\u9009\u5B57\u6BB5");
        }
        if (timezone === void 0) {
          continue;
        }
        if (typeof timezone !== "string" || !formatterFor(timezone)) {
          return invalidResponse("\u5730\u7406\u7F16\u7801\u5019\u9009\u65F6\u533A");
        }
        candidates.push({
          id,
          name: name2,
          lat: latitude,
          lon: longitude,
          timezone,
          admin1,
          country
        });
      }
      return candidates;
    },
    options
  );
}
function timesField(value, label) {
  if (!Array.isArray(value)) {
    return invalidResponse(label);
  }
  return value;
}
function finiteSeries(value, length, label) {
  if (!Array.isArray(value) || value.length !== length || !Array.from(value).every(
    (sample) => sample === null || typeof sample === "number" && Number.isFinite(sample)
  )) {
    return invalidResponse(label);
  }
  return value;
}
async function fetchWeather(location, dateISO, options = {}) {
  const date = localDate(location, dateISO);
  checkDateRange(date, FIRST_ARCHIVE_DATE, WEATHER_FORECAST_DAYS, "\u5929\u6C14\u9884\u62A5");
  const offset = localDayOffset(date);
  const url = date.day < date.today - FORECAST_PAST_DAYS * DAY_MS ? ARCHIVE_URL : FORECAST_URL;
  return requestJson(
    url,
    {
      latitude: location.lat,
      longitude: location.lon,
      daily: "weather_code,temperature_2m_max,temperature_2m_min",
      temperature_unit: "celsius",
      timezone: location.timezone,
      start_date: dateISO,
      end_date: dateISO
    },
    (data) => {
      validateResponseLocation(data, date, offset);
      const daily = objectField(data.daily, "\u5929\u6C14\u65E5\u6570\u636E");
      const units = objectField(data.daily_units, "\u5929\u6C14\u65E5\u6570\u636E\u5355\u4F4D");
      if (units.time !== "iso8601" || units.weather_code !== "wmo code" || units.temperature_2m_max !== "\xB0C" || units.temperature_2m_min !== "\xB0C") {
        return invalidResponse("\u5929\u6C14\u65E5\u6570\u636E\u5355\u4F4D");
      }
      const times = timesField(daily.time, "\u5929\u6C14\u65E5\u671F\u5217\u8868");
      if (times.length > 1 || times.length === 1 && times[0] !== dateISO) {
        return invalidResponse("\u5929\u6C14\u76EE\u6807\u65E5\u671F");
      }
      const [code] = finiteSeries(daily.weather_code, times.length, "\u5929\u6C14\u4EE3\u7801");
      const [tmax] = finiteSeries(daily.temperature_2m_max, times.length, "\u5929\u6C14\u6700\u9AD8\u6E29");
      const [tmin] = finiteSeries(daily.temperature_2m_min, times.length, "\u5929\u6C14\u6700\u4F4E\u6E29");
      if (code == null || tmax == null || tmin == null) {
        throw new OpenMeteoError("no-data", "\u8BE5\u65E5\u671F\u6CA1\u6709\u5B8C\u6574\u7684\u5929\u6C14\u6570\u636E");
      }
      if (!Number.isInteger(code) || code < 0 || tmin > tmax) {
        return invalidResponse("\u5929\u6C14\u4EE3\u7801\u6216\u6E29\u5EA6\u8303\u56F4");
      }
      return {
        code,
        condition: describeWeatherCode(code),
        tmax: Math.round(tmax),
        tmin: Math.round(tmin)
      };
    },
    options
  );
}
function hourlyTimes(value, dateISO) {
  const times = timesField(value, "\u7A7A\u6C14\u8D28\u91CF\u65F6\u95F4\u5217\u8868");
  const result = [];
  let previous = -1;
  for (const time of times) {
    const match = typeof time === "string" ? /^(\d{4}-\d{2}-\d{2})T(\d{2}):00(?::00(?:\.0+)?)?$/.exec(time) : null;
    const hour = Number(match?.[2]);
    if (typeof time !== "string" || !match || match[1] !== dateISO || hour > 23 || hour <= previous) {
      return invalidResponse("\u7A7A\u6C14\u8D28\u91CF\u76EE\u6807\u65E5\u671F\u6216\u6574\u70B9\u65F6\u6807");
    }
    previous = hour;
    result.push(time);
  }
  return result;
}
async function fetchAirQuality(location, dateISO, options = {}) {
  const date = localDate(location, dateISO);
  checkDateRange(date, FIRST_AIR_QUALITY_DATE, AIR_QUALITY_FORECAST_DAYS, "\u7A7A\u6C14\u8D28\u91CF");
  const offset = localDayOffset(date);
  return requestJson(
    AIR_QUALITY_URL,
    {
      latitude: location.lat,
      longitude: location.lon,
      hourly: POLLUTANT_KEYS.join(","),
      timezone: location.timezone,
      start_date: dateISO,
      end_date: dateISO
    },
    (data) => {
      validateResponseLocation(data, date, offset);
      const hourly = objectField(data.hourly, "\u7A7A\u6C14\u8D28\u91CF\u5C0F\u65F6\u6570\u636E");
      const rawUnits = objectField(data.hourly_units, "\u7A7A\u6C14\u8D28\u91CF\u5C0F\u65F6\u5355\u4F4D");
      if (rawUnits.time !== "iso8601") {
        return invalidResponse("\u7A7A\u6C14\u8D28\u91CF\u65F6\u95F4\u5355\u4F4D");
      }
      const times = hourlyTimes(hourly.time, dateISO);
      const series = {};
      const units = {};
      let hasSample = false;
      for (const key of POLLUTANT_KEYS) {
        const values = hourly[key];
        const unit = rawUnits[key];
        if (unit !== void 0 && unit !== "\xB5g/m\xB3" && unit !== "\u03BCg/m\xB3" && !(key === "carbon_monoxide" && unit === "mg/m\xB3")) {
          return invalidResponse("\u6C61\u67D3\u7269\u6D53\u5EA6\u5355\u4F4D");
        }
        if (values === void 0 || values === null) {
          continue;
        }
        if (typeof unit !== "string") {
          return invalidResponse("\u7F3A\u5C11\u6C61\u67D3\u7269\u6D53\u5EA6\u5355\u4F4D");
        }
        const samples = finiteSeries(values, times.length, "\u6C61\u67D3\u7269\u6D53\u5EA6\u6570\u7EC4");
        series[key] = samples;
        units[key] = unit;
        hasSample ||= samples.some((value) => value !== null);
      }
      if (!hasSample) {
        throw new OpenMeteoError("no-data", "\u8BE5\u65E5\u671F\u6CA1\u6709\u7A7A\u6C14\u8D28\u91CF\u6570\u636E");
      }
      return { times, series, units };
    },
    options
  );
}

// src/core/cityCache.ts
var MANUAL_PROVIDER = "manual";
var LEGACY_PROVIDER = "legacy-cache";
var FORBIDDEN_KEYS = /* @__PURE__ */ new Set(["__proto__", "constructor", "prototype"]);
function isPlainObject(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value, key);
}
function isValidTimezone(value) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
function setEntry(target, key, value) {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    configurable: true,
    writable: true
  });
}
function cloneMap(value) {
  if (!isPlainObject(value)) {
    return {};
  }
  const copy = {};
  for (const [key, entry] of Object.entries(value)) {
    setEntry(copy, key, isPlainObject(entry) ? { ...entry } : entry);
  }
  return copy;
}
function cloneLocationMap(value) {
  return cloneMap(value);
}
function cloneRecordMap(value) {
  return cloneMap(value);
}
function cloneAliasMap(value) {
  if (!isPlainObject(value)) {
    return {};
  }
  const copy = {};
  for (const [alias, key] of Object.entries(value)) {
    setEntry(copy, alias, key);
  }
  return copy;
}
function cacheVersion(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
}
function cityIdentityKey(record) {
  return [
    record.provider,
    String(record.providerId),
    record.admin1 ?? "",
    record.country ?? "",
    record.lat.toFixed(6),
    record.lon.toFixed(6)
  ].map((part) => encodeURIComponent(part)).join("|");
}
function isUsableLocation(value) {
  if (!isPlainObject(value)) {
    return false;
  }
  const location = value;
  return typeof location.name === "string" && location.name.trim().length > 0 && typeof location.lat === "number" && Number.isFinite(location.lat) && location.lat >= -90 && location.lat <= 90 && typeof location.lon === "number" && Number.isFinite(location.lon) && location.lon >= -180 && location.lon <= 180 && typeof location.timezone === "string" && location.timezone.trim().length > 0 && isValidTimezone(location.timezone);
}
function isUsableCityRecord(value) {
  if (!isUsableLocation(value)) {
    return false;
  }
  const record = value;
  return typeof record.provider === "string" && record.provider.trim().length > 0 && typeof record.providerId === "number" && Number.isInteger(record.providerId) && record.providerId >= 0;
}
function cityRecordFromLocation(alias, location, defaultProvider = MANUAL_PROVIDER) {
  const provider = typeof location.provider === "string" && location.provider.trim() ? location.provider : typeof location.providerId === "number" && Number.isInteger(location.providerId) ? CITY_PROVIDER : defaultProvider;
  return {
    provider,
    providerId: typeof location.providerId === "number" && Number.isInteger(location.providerId) && location.providerId >= 0 ? location.providerId : 0,
    name: location.name.trim() || alias,
    lat: location.lat,
    lon: location.lon,
    timezone: location.timezone,
    ...typeof location.admin1 === "string" ? { admin1: location.admin1 } : {},
    ...typeof location.country === "string" ? { country: location.country } : {}
  };
}
function cityLocationFromRecord(record) {
  return {
    name: record.name,
    lat: record.lat,
    lon: record.lon,
    timezone: record.timezone
  };
}
function resolveCachedCity(settings, alias) {
  const aliases = isPlainObject(settings.cityAliases) ? settings.cityAliases : null;
  const records = isPlainObject(settings.cityRecords) ? settings.cityRecords : null;
  if (aliases && records && hasOwn(aliases, alias)) {
    const key = aliases[alias];
    if (typeof key === "string" && hasOwn(records, key)) {
      const record = records[key];
      if (isUsableCityRecord(record)) {
        return cityLocationFromRecord(record);
      }
    }
  }
  const locations = isPlainObject(settings.savedLocations) ? settings.savedLocations : null;
  if (locations && hasOwn(locations, alias)) {
    const location = locations[alias];
    if (isUsableLocation(location)) {
      return cityLocationFromRecord(location);
    }
  }
  return void 0;
}
function sameRecord(left, right) {
  return left.provider === right.provider && left.providerId === right.providerId && left.name === right.name && left.lat === right.lat && left.lon === right.lon && left.timezone === right.timezone && (left.admin1 ?? "") === (right.admin1 ?? "") && (left.country ?? "") === (right.country ?? "");
}
function currentState(settings) {
  return {
    savedLocations: cloneLocationMap(settings.savedLocations),
    cityRecords: cloneRecordMap(settings.cityRecords),
    cityAliases: cloneAliasMap(settings.cityAliases),
    cityCacheVersion: cacheVersion(settings.cityCacheVersion),
    cityCacheBackup: cloneCityCacheSnapshot(settings.cityCacheBackup)
  };
}
function planCityMigration(settings) {
  const state = currentState(settings);
  if (state.cityCacheVersion >= 1) {
    return { applied: false, next: state, conflicts: [], migratedAliases: [] };
  }
  if (!isPlainObject(settings.savedLocations)) {
    return { applied: false, next: state, conflicts: [], migratedAliases: [] };
  }
  const legacyEntries = Object.entries(settings.savedLocations);
  if (legacyEntries.length === 0) {
    return { applied: false, next: state, conflicts: [], migratedAliases: [] };
  }
  const records = state.cityRecords;
  const aliases = state.cityAliases;
  const conflicts = [];
  const migratedAliases = [];
  for (const [alias, location] of legacyEntries) {
    if (alias.trim().length === 0 || FORBIDDEN_KEYS.has(alias)) {
      conflicts.push(`\u65E7\u57CE\u5E02\u7F13\u5B58\u522B\u540D\u300C${alias}\u300D\u65E0\u6548\uFF0C\u672A\u8FC1\u79FB`);
      continue;
    }
    if (!isUsableLocation(location)) {
      conflicts.push(`\u65E7\u57CE\u5E02\u7F13\u5B58\u300C${alias}\u300D\u7F3A\u5C11\u6709\u6548\u5750\u6807\u6216\u65F6\u533A\uFF0C\u672A\u8FC1\u79FB`);
      continue;
    }
    const record = cityRecordFromLocation(alias, location, LEGACY_PROVIDER);
    const key = cityIdentityKey(record);
    if (hasOwn(aliases, alias) && aliases[alias] !== key) {
      conflicts.push(`\u522B\u540D\u300C${alias}\u300D\u5DF2\u6307\u5411\u5176\u4ED6\u57CE\u5E02\u8BB0\u5F55\uFF0C\u4FDD\u7559\u73B0\u6709\u6620\u5C04`);
      continue;
    }
    if (hasOwn(records, key) && !sameRecord(records[key], record)) {
      conflicts.push(`\u57CE\u5E02\u8BB0\u5F55\u300C${key}\u300D\u5DF2\u5B58\u5728\u4E14\u5185\u5BB9\u4E0D\u540C\uFF0C\u4FDD\u7559\u73B0\u6709\u8BB0\u5F55`);
      continue;
    }
    if (!hasOwn(records, key)) {
      setEntry(records, key, record);
    }
    setEntry(aliases, alias, key);
    migratedAliases.push(alias);
  }
  if (migratedAliases.length === 0) {
    return { applied: false, next: state, conflicts, migratedAliases };
  }
  const snapshot = {
    savedLocations: cloneLocationMap(settings.savedLocations),
    cityRecords: cloneRecordMap(settings.cityRecords),
    cityAliases: cloneAliasMap(settings.cityAliases),
    cityCacheVersion: cacheVersion(settings.cityCacheVersion)
  };
  return {
    applied: true,
    next: {
      savedLocations: state.savedLocations,
      cityRecords: records,
      cityAliases: aliases,
      cityCacheVersion: 1,
      cityCacheBackup: snapshot
    },
    conflicts,
    migratedAliases
  };
}
function rollbackCityCache(settings) {
  const backup = settings.cityCacheBackup;
  if (!isPlainObject(backup)) {
    return null;
  }
  if (!isPlainObject(backup.savedLocations) || !isPlainObject(backup.cityRecords) || !isPlainObject(backup.cityAliases)) {
    return null;
  }
  return {
    ...settings,
    savedLocations: cloneLocationMap(backup.savedLocations),
    cityRecords: cloneRecordMap(backup.cityRecords),
    cityAliases: cloneAliasMap(backup.cityAliases),
    cityCacheVersion: cacheVersion(backup.cityCacheVersion),
    cityCacheBackup: null
  };
}
function withCitySelection(settings, change) {
  const record = cityRecordFromLocation(
    change.alias,
    change.location,
    MANUAL_PROVIDER
  );
  const key = cityIdentityKey(record);
  const savedLocations = cloneLocationMap(settings.savedLocations);
  setEntry(savedLocations, change.alias, cityLocationFromRecord(record));
  const cityRecords = cloneRecordMap(settings.cityRecords);
  setEntry(cityRecords, key, record);
  const cityAliases = cloneAliasMap(settings.cityAliases);
  setEntry(cityAliases, change.alias, key);
  return {
    ...settings,
    savedLocations,
    cityRecords,
    cityAliases,
    cityCacheVersion: 1,
    defaultCity: change.setAsDefault ? change.alias : settings.defaultCity
  };
}
function removeCityAlias(settings, alias) {
  const savedLocations = cloneLocationMap(settings.savedLocations);
  delete savedLocations[alias];
  const cityAliases = cloneAliasMap(settings.cityAliases);
  const key = hasOwn(cityAliases, alias) ? cityAliases[alias] : void 0;
  delete cityAliases[alias];
  const cityRecords = cloneRecordMap(settings.cityRecords);
  if (typeof key === "string" && hasOwn(cityRecords, key) && !Object.values(cityAliases).includes(key)) {
    delete cityRecords[key];
  }
  return { ...settings, savedLocations, cityRecords, cityAliases };
}
function cloneCityCacheSnapshot(snapshot) {
  if (!isPlainObject(snapshot)) {
    return null;
  }
  return {
    savedLocations: cloneLocationMap(snapshot.savedLocations),
    cityRecords: cloneRecordMap(snapshot.cityRecords),
    cityAliases: cloneAliasMap(snapshot.cityAliases),
    cityCacheVersion: cacheVersion(snapshot.cityCacheVersion)
  };
}

// src/core/aqi.ts
var IAQI_LEVELS = [0, 50, 100, 150, 200, 300, 400, 500];
var IAQI_LEVELS_O3 = [0, 50, 100, 150, 200, 300];
var O3_1H_2012_BP = [0, 160, 200, 300, 400, 800, 1e3, 1200];
var DAILY_VALID_HOURS = 20;
var O3_WINDOW_VALID_HOURS = 6;
var O3_MIN_VALID_WINDOWS = 14;
var O3_EXCEPTION_LIMIT = 160;
var O3_WINDOW_COUNT = 17;
var O3_UPPER_BOUND = 800;
var AQI_CATEGORIES = [
  [50, "\u4F18"],
  [100, "\u826F"],
  [150, "\u8F7B\u5EA6\u6C61\u67D3"],
  [200, "\u4E2D\u5EA6\u6C61\u67D3"],
  [300, "\u91CD\u5EA6\u6C61\u67D3"],
  [Number.POSITIVE_INFINITY, "\u4E25\u91CD\u6C61\u67D3"]
];
var CONFIG_2026 = {
  id: "HJ 633-2026",
  concentrationRounding: "gb-t-8170",
  includeO3OneHour: false,
  expectedIndicators: 6,
  pollutants: {
    pm2_5: {
      label: "PM2.5",
      bp: [0, 35, 60, 115, 150, 250, 350, 500],
      levels: IAQI_LEVELS,
      avg: "24h"
    },
    pm10: {
      label: "PM10",
      bp: [0, 50, 120, 250, 350, 420, 500, 600],
      levels: IAQI_LEVELS,
      avg: "24h"
    },
    sulphur_dioxide: {
      label: "SO2",
      bp: [0, 50, 150, 475, 800, 1600, 2100, 2620],
      levels: IAQI_LEVELS,
      avg: "24h"
    },
    nitrogen_dioxide: {
      label: "NO2",
      bp: [0, 40, 80, 180, 280, 565, 750, 940],
      levels: IAQI_LEVELS,
      avg: "24h"
    },
    carbon_monoxide: {
      label: "CO",
      bp: [0, 2, 4, 14, 24, 36, 48, 60],
      levels: IAQI_LEVELS,
      avg: "24h"
    },
    ozone: {
      label: "O3",
      bp: [0, 100, 160, 215, 265, 800],
      levels: IAQI_LEVELS_O3,
      avg: "8h"
    }
  }
};
var CONFIG_2012 = {
  id: "HJ 633-2012",
  // HJ 633-2012 未在正文规定 GB/T 8170 浓度修约；旧日期保留未修约日均值。
  concentrationRounding: "none",
  includeO3OneHour: true,
  expectedIndicators: 7,
  pollutants: {
    pm2_5: {
      label: "PM2.5",
      bp: [0, 35, 75, 115, 150, 250, 350, 500],
      levels: IAQI_LEVELS,
      avg: "24h"
    },
    pm10: {
      label: "PM10",
      bp: [0, 50, 150, 250, 350, 420, 500, 600],
      levels: IAQI_LEVELS,
      avg: "24h"
    },
    sulphur_dioxide: {
      label: "SO2",
      bp: [0, 50, 150, 475, 800, 1600, 2100, 2620],
      levels: IAQI_LEVELS,
      avg: "24h"
    },
    nitrogen_dioxide: {
      label: "NO2",
      bp: [0, 40, 80, 180, 280, 565, 750, 940],
      levels: IAQI_LEVELS,
      avg: "24h"
    },
    carbon_monoxide: {
      label: "CO",
      bp: [0, 2, 4, 14, 24, 36, 48, 60],
      levels: IAQI_LEVELS,
      avg: "24h"
    },
    ozone: {
      label: "O3",
      bp: [0, 100, 160, 215, 265, 800],
      levels: IAQI_LEVELS_O3,
      avg: "8h"
    }
  }
};
function isValidIsoDate(dateISO) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateISO);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
function standardForDate(dateISO) {
  if (!isValidIsoDate(dateISO)) {
    throw new Error(`\u65E0\u6548\u65E5\u671F\uFF1A${dateISO}`);
  }
  if (dateISO < "2016-01-01") {
    return "unsupported";
  }
  if (dateISO < "2026-03-01") {
    return "HJ 633-2012";
  }
  return "HJ 633-2026";
}
function roundHalfEven(value, decimals = 0) {
  if (!Number.isFinite(value)) {
    throw new Error(`\u65E0\u6CD5\u4FEE\u7EA6\u975E\u6709\u9650\u6570\uFF1A${value}`);
  }
  const factor = 10 ** decimals;
  const scaled = value * factor;
  const lower = Math.floor(scaled);
  const fraction = scaled - lower;
  const epsilon = 4 * Number.EPSILON * Math.abs(scaled);
  if (fraction > 0.5 + epsilon) {
    return (lower + 1) / factor;
  }
  if (fraction < 0.5 - epsilon) {
    return lower / factor;
  }
  return (lower % 2 === 0 ? lower : lower + 1) / factor;
}
function calcIaqi(concentration, breakpoints, levels) {
  if (!Number.isFinite(concentration)) {
    throw new Error(`\u65E0\u6CD5\u8BA1\u7B97\u975E\u6709\u9650\u6D53\u5EA6\uFF1A${concentration}`);
  }
  if (breakpoints.length !== levels.length || breakpoints.length < 2) {
    throw new Error("IAQI \u65AD\u70B9\u4E0E\u6863\u4F4D\u6570\u91CF\u4E0D\u5339\u914D");
  }
  if (concentration <= breakpoints[0]) {
    return levels[0];
  }
  for (let i = 1; i < breakpoints.length; i++) {
    if (concentration <= breakpoints[i]) {
      const loBp = breakpoints[i - 1];
      const hiBp = breakpoints[i];
      const loLevel = levels[i - 1];
      const hiLevel = levels[i];
      const value = (hiLevel - loLevel) / (hiBp - loBp) * (concentration - loBp) + loLevel;
      return Math.ceil(value - 1e-9);
    }
  }
  return levels[levels.length - 1];
}
function mean(values) {
  let total = 0;
  for (const value of values) {
    total += value;
  }
  return total / values.length;
}
function categorize(aqi) {
  return AQI_CATEGORIES.find(([limit]) => aqi <= limit)?.[1] ?? "\u4E25\u91CD\u6C61\u67D3";
}
function parseHourLabel(label) {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):00(?::00(?:\.0+)?)?$/.exec(
    label
  );
  if (!match) {
    return null;
  }
  const hour = Number(match[2]);
  if (hour > 23) {
    return null;
  }
  return { dateISO: match[1], hour };
}
function buildTimeIndex(times, dateISO) {
  const hourIndices = /* @__PURE__ */ new Map();
  let previousHour = -1;
  let outOfOrder = false;
  let duplicateHours = 0;
  let invalidTimestamps = 0;
  let crossDayValues = 0;
  for (let index = 0; index < times.length; index++) {
    const parsed = parseHourLabel(times[index]);
    if (!parsed) {
      invalidTimestamps++;
      continue;
    }
    if (parsed.dateISO !== dateISO) {
      crossDayValues++;
      continue;
    }
    if (parsed.hour < previousHour) {
      outOfOrder = true;
    }
    previousHour = parsed.hour;
    const existing = hourIndices.get(parsed.hour);
    if (existing) {
      existing.push(index);
      duplicateHours++;
    } else {
      hourIndices.set(parsed.hour, [index]);
    }
  }
  return {
    hourIndices,
    outOfOrder,
    duplicateHours,
    invalidTimestamps,
    crossDayValues
  };
}
function normalizeUnit(unit) {
  return (unit ?? "").toLowerCase().replace(/μ/g, "\xB5").replace(/\s+/g, "").replace(/\/m(?:³|\^3)$/, "/m3");
}
function unitFactor(key, label, unit) {
  const normalized = normalizeUnit(unit);
  const isMicrogramsPerCubicMeter = normalized === "\xB5g/m3" || normalized === "ug/m3";
  if (key === "carbon_monoxide") {
    if (!normalized) {
      return { factor: 1, issue: "CO \u7F3A\u5C11\u5355\u4F4D\uFF0C\u672A\u53C2\u4E0E\u8BA1\u7B97" };
    }
    if (isMicrogramsPerCubicMeter) {
      return { factor: 1e-3 };
    }
    if (normalized === "mg/m3") {
      return { factor: 1 };
    }
    return { factor: 1, issue: `CO \u5355\u4F4D\u65E0\u6CD5\u8BC6\u522B\uFF1A${unit}` };
  }
  if (!normalized) {
    return { factor: 1 };
  }
  if (isMicrogramsPerCubicMeter) {
    return { factor: 1 };
  }
  return { factor: 1, issue: `${label} \u5355\u4F4D\u65E0\u6CD5\u8BC6\u522B\uFF1A${unit}` };
}
function normalizePollutant(data, timeIndex, key, config) {
  const slots = Array.from({ length: 24 }, () => null);
  const series = data.series[key];
  const lengthMismatch = series !== void 0 && series !== null && series.length !== data.times.length;
  if (series === void 0 || series === null) {
    return {
      slots,
      validHours: 0,
      lengthMismatch: false,
      negativeValues: 0,
      invalidValues: 0
    };
  }
  const unit = unitFactor(key, config.label, data.units[key]);
  if (unit.issue) {
    return {
      slots,
      validHours: 0,
      lengthMismatch,
      negativeValues: 0,
      invalidValues: 0,
      unitIssue: unit.issue
    };
  }
  let negativeValues = 0;
  let invalidValues = 0;
  for (let hour = 0; hour < 24; hour++) {
    const indices = timeIndex.hourIndices.get(hour);
    if (!indices) {
      continue;
    }
    for (const index of indices) {
      if (index >= series.length) {
        continue;
      }
      const raw = series[index];
      if (raw === null || raw === void 0) {
        continue;
      }
      if (typeof raw !== "number" || !Number.isFinite(raw)) {
        invalidValues++;
        continue;
      }
      if (raw < 0) {
        negativeValues++;
        continue;
      }
      slots[hour] = raw * unit.factor;
      break;
    }
  }
  const validHours = slots.filter((value) => value !== null).length;
  return {
    slots,
    validHours,
    lengthMismatch,
    negativeValues,
    invalidValues,
    unitIssue: unit.issue
  };
}
function computeO3(slots, standard) {
  const windowMeans = [];
  for (let start = 0; start <= 16; start++) {
    const values = slots.slice(start, start + 8).filter((value) => value !== null);
    if (values.length >= O3_WINDOW_VALID_HOURS) {
      windowMeans.push(mean(values));
    }
  }
  const validWindows = windowMeans.length;
  const validHours = slots.filter((value) => value !== null).length;
  if (validWindows === 0) {
    return {
      concentration: null,
      iaqi: null,
      validHours,
      validWindows,
      reason: "\u6CA1\u6709\u6709\u6548\u7684 8 \u5C0F\u65F6\u5E73\u5747\u7A97\u53E3",
      notes: []
    };
  }
  const max8h = Math.max(...windowMeans);
  const exception = validWindows < O3_MIN_VALID_WINDOWS && max8h > O3_EXCEPTION_LIMIT;
  if (validWindows < O3_MIN_VALID_WINDOWS && !exception) {
    return {
      concentration: null,
      iaqi: null,
      validHours,
      validWindows,
      reason: `\u6709\u6548 8 \u5C0F\u65F6\u7A97\u53E3\u4E0D\u8DB3\uFF08${validWindows}/${O3_MIN_VALID_WINDOWS}\uFF09`,
      notes: []
    };
  }
  const notes = [];
  if (exception) {
    notes.push(
      `O3 \u4EC5\u6709 ${validWindows} \u4E2A\u6709\u6548 8 \u5C0F\u65F6\u7A97\u53E3\uFF0C\u65E5\u6700\u5927 8 \u5C0F\u65F6\u6D53\u5EA6 ${max8h} \u8D85\u8FC7 ${O3_EXCEPTION_LIMIT} \xB5g/m\xB3\uFF0C\u6309 HJ 663 6.1.2 \u4F8B\u5916\u5224\u5B9A\u6709\u6548`
    );
  }
  if (standard === "HJ 633-2026") {
    const concentration = roundHalfEven(max8h, 0);
    return {
      concentration,
      iaqi: calcIaqi(
        concentration,
        CONFIG_2026.pollutants.ozone.bp,
        CONFIG_2026.pollutants.ozone.levels
      ),
      validHours,
      validWindows,
      notes
    };
  }
  if (max8h > O3_UPPER_BOUND) {
    notes.push(
      "O3 8 \u5C0F\u65F6\u6D53\u5EA6\u9AD8\u4E8E 800 \xB5g/m\xB3\uFF0C\u6309 HJ 633-2012 \u6539\u7528 1 \u5C0F\u65F6\u5E73\u5747\u6D53\u5EA6\u8BA1\u7B97 IAQI"
    );
    return {
      concentration: null,
      iaqi: null,
      validHours,
      validWindows,
      reason: "O3 8 \u5C0F\u65F6\u6D53\u5EA6\u9AD8\u4E8E 800 \xB5g/m\xB3\uFF0C\u6309 HJ 633-2012 \u6539\u7528 1 \u5C0F\u65F6\u5E73\u5747",
      notes
    };
  }
  return {
    concentration: max8h,
    iaqi: calcIaqi(
      max8h,
      CONFIG_2012.pollutants.ozone.bp,
      CONFIG_2012.pollutants.ozone.levels
    ),
    validHours,
    validWindows,
    notes
  };
}
function emptyQuality() {
  return {
    outOfOrder: false,
    duplicateHours: 0,
    invalidTimestamps: 0,
    crossDayValues: 0,
    lengthMismatch: false,
    negativeValues: 0,
    invalidValues: 0,
    unitIssues: [],
    providerSampleType: "instantaneous-model"
  };
}
function unsupportedResult() {
  const perPollutant = {};
  for (const key of POLLUTANT_KEYS) {
    const label = CONFIG_2026.pollutants[key].label;
    perPollutant[label] = {
      label,
      concentration: null,
      iaqi: null,
      status: "missing",
      validHours: 0,
      expectedHours: 24,
      reason: "\u65E0\u9002\u7528\u6807\u51C6"
    };
  }
  return {
    value: null,
    standard: "unsupported",
    category: null,
    primaryPollutants: [],
    missing: Object.keys(perPollutant),
    perPollutant,
    coverage: {
      expectedHours: 24,
      o3ValidWindows: 0,
      o3ExpectedWindows: O3_WINDOW_COUNT
    },
    quality: emptyQuality(),
    source: "open-meteo-cams-model",
    notes: ["\u8BE5\u65E5\u671F\u65E9\u4E8E HJ 633-2012 \u5B9E\u65BD\u65E5\u671F\uFF082016-01-01\uFF09\uFF0C\u65E0\u9002\u7528 AQI \u6807\u51C6"]
  };
}
function computeDailyAqi(data, dateISO) {
  const standard = standardForDate(dateISO);
  if (standard === "unsupported") {
    return unsupportedResult();
  }
  const config = standard === "HJ 633-2026" ? CONFIG_2026 : CONFIG_2012;
  const timeIndex = buildTimeIndex(data.times, dateISO);
  const quality = {
    outOfOrder: timeIndex.outOfOrder,
    duplicateHours: timeIndex.duplicateHours,
    invalidTimestamps: timeIndex.invalidTimestamps,
    crossDayValues: timeIndex.crossDayValues,
    lengthMismatch: false,
    negativeValues: 0,
    invalidValues: 0,
    unitIssues: [],
    providerSampleType: "instantaneous-model"
  };
  const perPollutant = {};
  const notes = [];
  let o3ValidWindows = 0;
  for (const key of POLLUTANT_KEYS) {
    const pollutantConfig = config.pollutants[key];
    const normalized = normalizePollutant(
      data,
      timeIndex,
      key,
      pollutantConfig
    );
    quality.lengthMismatch ||= normalized.lengthMismatch;
    quality.negativeValues += normalized.negativeValues;
    quality.invalidValues += normalized.invalidValues;
    if (normalized.unitIssue) {
      quality.unitIssues.push(normalized.unitIssue);
    }
    if (key === "ozone") {
      const o3 = computeO3(normalized.slots, standard);
      o3ValidWindows = o3.validWindows;
      notes.push(...o3.notes);
      perPollutant[pollutantConfig.label] = {
        label: pollutantConfig.label,
        concentration: o3.concentration,
        iaqi: o3.iaqi,
        status: o3.iaqi === null ? "missing" : "valid",
        validHours: o3.validHours,
        expectedHours: 24,
        validWindows: o3.validWindows,
        expectedWindows: O3_WINDOW_COUNT,
        reason: o3.reason
      };
      if (config.includeO3OneHour) {
        const validOneHour = normalized.slots.filter(
          (value2) => value2 !== null
        );
        if (validOneHour.length === 0) {
          perPollutant["O3-1h"] = {
            label: "O3-1h",
            concentration: null,
            iaqi: null,
            status: "missing",
            validHours: 0,
            expectedHours: 24,
            reason: "\u6CA1\u6709\u6709\u6548\u7684 1 \u5C0F\u65F6\u5E73\u5747\u6570\u636E"
          };
        } else {
          const maxOneHour = Math.max(...validOneHour);
          perPollutant["O3-1h"] = {
            label: "O3-1h",
            concentration: maxOneHour,
            iaqi: calcIaqi(maxOneHour, O3_1H_2012_BP, IAQI_LEVELS),
            status: "valid",
            validHours: validOneHour.length,
            expectedHours: 24
          };
        }
      }
      continue;
    }
    if (normalized.validHours < DAILY_VALID_HOURS) {
      perPollutant[pollutantConfig.label] = {
        label: pollutantConfig.label,
        concentration: null,
        iaqi: null,
        status: "missing",
        validHours: normalized.validHours,
        expectedHours: 24,
        reason: `\u6709\u6548\u5C0F\u65F6\u6570\u4E0D\u8DB3\uFF08${normalized.validHours}/${DAILY_VALID_HOURS}\uFF09`
      };
      continue;
    }
    const validValues = normalized.slots.filter(
      (value2) => value2 !== null
    );
    const rawMean = mean(validValues);
    const concentration = config.concentrationRounding === "gb-t-8170" ? roundHalfEven(
      rawMean,
      key === "carbon_monoxide" ? 1 : 0
    ) : rawMean;
    const iaqi = calcIaqi(
      concentration,
      pollutantConfig.bp,
      pollutantConfig.levels
    );
    perPollutant[pollutantConfig.label] = {
      label: pollutantConfig.label,
      concentration,
      iaqi,
      status: "valid",
      validHours: normalized.validHours,
      expectedHours: 24
    };
  }
  const entries = Object.values(perPollutant);
  const missing = entries.filter((entry) => entry.status === "missing").map((entry) => entry.label);
  const available = entries.filter(
    (entry) => entry.iaqi !== null
  );
  let value = null;
  if (available.length === 0) {
    notes.push("\u6240\u6709\u6C61\u67D3\u7269\u5747\u65E0\u6709\u6548\u6570\u636E\uFF0CAQI \u4E0D\u53EF\u7528");
  } else {
    const maxIaqi = Math.max(...available.map((entry) => entry.iaqi));
    if (available.length === config.expectedIndicators) {
      value = maxIaqi;
    } else if (maxIaqi > 100) {
      value = maxIaqi;
      notes.push(`AQI \u4E3A\u90E8\u5206\u7ED3\u679C\uFF0C\u7F3A\u9879\uFF1A${missing.join("\u3001")}`);
    } else {
      notes.push(
        `\u7F3A\u9879\uFF1A${missing.join("\u3001")}\uFF1B\u53EF\u7528\u6C61\u67D3\u7269\u6700\u5927 IAQI \u4E3A ${maxIaqi}\uFF08\u2264100\uFF09\uFF0CAQI \u4E0D\u53EF\u7528`
      );
    }
  }
  const category = value === null ? null : categorize(value);
  const primaryPollutants = value !== null && value > 50 ? Array.from(
    new Set(
      available.filter((entry) => entry.iaqi === value).map(
        (entry) => entry.label === "O3-1h" ? "O3" : entry.label
      )
    )
  ) : [];
  return {
    value,
    standard,
    category,
    primaryPollutants,
    missing,
    perPollutant,
    coverage: {
      expectedHours: 24,
      o3ValidWindows,
      o3ExpectedWindows: O3_WINDOW_COUNT
    },
    quality,
    source: "open-meteo-cams-model",
    notes
  };
}

// src/core/settingsValidation.ts
var SettingsValidationError = class extends Error {
  constructor(issues) {
    super(
      `\u914D\u7F6E\u6709\u8BEF\uFF1A${issues.map((issue) => `${issue.field}\uFF1A${issue.message}`).join("\uFF1B")}`
    );
    this.name = "SettingsValidationError";
    this.issues = issues;
  }
};
var FORBIDDEN_KEYS2 = /* @__PURE__ */ new Set(["__proto__", "constructor", "prototype"]);
var DAILY_FILL_MIN_DELAY_MS = 500;
var DAILY_FILL_MAX_DELAY_MS = 5e3;
function isForbiddenObjectKey(value) {
  return FORBIDDEN_KEYS2.has(value);
}
function isPlainObject2(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
function hasControlCharacters(value) {
  return /[\u0000-\u001f\u007f]/.test(value);
}
function isValidTimezone2(value) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
function validateFolderPath(value, add) {
  if (typeof value !== "string") {
    add("diaryFolder", "\u5FC5\u987B\u662F\u5B57\u7B26\u4E32");
    return;
  }
  if (hasControlCharacters(value)) {
    add("diaryFolder", "\u4E0D\u80FD\u5305\u542B\u63A7\u5236\u5B57\u7B26");
  }
  const path = value.trim();
  if (path === "" || path === "/") {
    return;
  }
  if (path.startsWith("/")) {
    add("diaryFolder", "\u5FC5\u987B\u662F vault \u76F8\u5BF9\u8DEF\u5F84");
  }
  if (path.includes("\\")) {
    add("diaryFolder", "\u8DEF\u5F84\u5FC5\u987B\u4F7F\u7528 / \u5206\u9694");
  }
  const segments = path.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    add("diaryFolder", "\u4E0D\u80FD\u5305\u542B\u7A7A\u6BB5\u3001. \u6216 ..");
  }
}
function validatePropertyKey(field, value, add) {
  if (typeof value !== "string") {
    add(field, "\u5FC5\u987B\u662F\u5B57\u7B26\u4E32");
    return null;
  }
  if (value.length === 0 || value.trim().length === 0) {
    add(field, "\u4E0D\u80FD\u4E3A\u7A7A");
    return null;
  }
  if (value !== value.trim()) {
    add(field, "\u4E0D\u80FD\u6709\u9996\u5C3E\u7A7A\u767D");
    return null;
  }
  if (hasControlCharacters(value)) {
    add(field, "\u4E0D\u80FD\u5305\u542B\u63A7\u5236\u5B57\u7B26");
    return null;
  }
  if (FORBIDDEN_KEYS2.has(value)) {
    add(field, "\u4E0D\u80FD\u4F7F\u7528 __proto__\u3001constructor \u6216 prototype");
    return null;
  }
  return value;
}
function validateCoordinate(field, value, min, max, add) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    add(field, "\u5FC5\u987B\u662F\u6709\u9650\u6570\u5B57");
    return;
  }
  if (value < min || value > max) {
    add(field, `\u5FC5\u987B\u5728 ${min} \u5230 ${max} \u4E4B\u95F4`);
  }
}
function validateSavedLocations(value, add) {
  if (!isPlainObject2(value)) {
    add("savedLocations", "\u5FC5\u987B\u662F\u57CE\u5E02\u5BF9\u8C61");
    return;
  }
  for (const [name, entry] of Object.entries(value)) {
    const field = `savedLocations.${name}`;
    if (name.length === 0 || name.trim().length === 0) {
      add(field, "\u57CE\u5E02\u540D\u4E0D\u80FD\u4E3A\u7A7A");
    }
    if (FORBIDDEN_KEYS2.has(name)) {
      add(field, "\u57CE\u5E02\u540D\u4E0D\u80FD\u4F7F\u7528\u5371\u9669\u5BF9\u8C61\u952E");
    }
    if (!isPlainObject2(entry)) {
      add(field, "\u57CE\u5E02\u7F13\u5B58\u5FC5\u987B\u662F\u5BF9\u8C61");
      continue;
    }
    if (typeof entry.name !== "string" || entry.name.trim().length === 0) {
      add(`${field}.name`, "\u57CE\u5E02\u540D\u5FC5\u987B\u662F\u975E\u7A7A\u5B57\u7B26\u4E32");
    }
    validateCoordinate(`${field}.lat`, entry.lat, -90, 90, add);
    validateCoordinate(`${field}.lon`, entry.lon, -180, 180, add);
    if (typeof entry.timezone !== "string" || entry.timezone.trim().length === 0) {
      add(`${field}.timezone`, "\u65F6\u533A\u5FC5\u987B\u662F\u975E\u7A7A\u5B57\u7B26\u4E32");
    } else if (!isValidTimezone2(entry.timezone)) {
      add(`${field}.timezone`, `\u65F6\u533A\u65E0\u6548\uFF1A${entry.timezone}`);
    }
  }
}
function validateCityRecords(value, add) {
  if (!isPlainObject2(value)) {
    add("cityRecords", "\u5FC5\u987B\u662F\u57CE\u5E02\u8BB0\u5F55\u5BF9\u8C61");
    return;
  }
  for (const [key, entry] of Object.entries(value)) {
    const field = `cityRecords.${key}`;
    if (key.length === 0 || FORBIDDEN_KEYS2.has(key)) {
      add(field, "\u57CE\u5E02\u8BB0\u5F55\u952E\u65E0\u6548");
    }
    if (!isPlainObject2(entry)) {
      add(field, "\u57CE\u5E02\u8BB0\u5F55\u5FC5\u987B\u662F\u5BF9\u8C61");
      continue;
    }
    if (typeof entry.provider !== "string" || entry.provider.trim().length === 0) {
      add(`${field}.provider`, "\u63D0\u4F9B\u65B9\u5FC5\u987B\u662F\u975E\u7A7A\u5B57\u7B26\u4E32");
    }
    if (typeof entry.providerId !== "number" || !Number.isInteger(entry.providerId) || entry.providerId < 0) {
      add(`${field}.providerId`, "\u63D0\u4F9B\u65B9 ID \u5FC5\u987B\u662F\u975E\u8D1F\u6574\u6570");
    }
    if (typeof entry.name !== "string" || entry.name.trim().length === 0) {
      add(`${field}.name`, "\u57CE\u5E02\u540D\u5FC5\u987B\u662F\u975E\u7A7A\u5B57\u7B26\u4E32");
    }
    validateCoordinate(`${field}.lat`, entry.lat, -90, 90, add);
    validateCoordinate(`${field}.lon`, entry.lon, -180, 180, add);
    if (typeof entry.timezone !== "string" || entry.timezone.trim().length === 0) {
      add(`${field}.timezone`, "\u65F6\u533A\u5FC5\u987B\u662F\u975E\u7A7A\u5B57\u7B26\u4E32");
    } else if (!isValidTimezone2(entry.timezone)) {
      add(`${field}.timezone`, `\u65F6\u533A\u65E0\u6548\uFF1A${entry.timezone}`);
    }
    if (entry.admin1 !== void 0 && typeof entry.admin1 !== "string") {
      add(`${field}.admin1`, "\u884C\u653F\u533A\u5FC5\u987B\u662F\u5B57\u7B26\u4E32");
    }
    if (entry.country !== void 0 && typeof entry.country !== "string") {
      add(`${field}.country`, "\u56FD\u5BB6\u5FC5\u987B\u662F\u5B57\u7B26\u4E32");
    }
  }
}
function validateCityAliases(value, add) {
  if (!isPlainObject2(value)) {
    add("cityAliases", "\u5FC5\u987B\u662F\u522B\u540D\u5BF9\u8C61");
    return;
  }
  for (const [alias, key] of Object.entries(value)) {
    const field = `cityAliases.${alias}`;
    if (alias.length === 0 || alias.trim().length === 0) {
      add(field, "\u522B\u540D\u4E0D\u80FD\u4E3A\u7A7A");
    }
    if (FORBIDDEN_KEYS2.has(alias)) {
      add(field, "\u522B\u540D\u4E0D\u80FD\u4F7F\u7528\u5371\u9669\u5BF9\u8C61\u952E");
    }
    if (typeof key !== "string" || key.trim().length === 0) {
      add(field, "\u5FC5\u987B\u6307\u5411\u57CE\u5E02\u8BB0\u5F55\u952E");
    }
  }
}
function validateCityCacheBackup(value, add) {
  if (value === null) {
    return;
  }
  if (!isPlainObject2(value)) {
    add("cityCacheBackup", "\u5FC5\u987B\u662F\u5BF9\u8C61\u6216 null");
    return;
  }
  if (!isPlainObject2(value.savedLocations) || !isPlainObject2(value.cityRecords) || !isPlainObject2(value.cityAliases)) {
    add("cityCacheBackup", "\u5FEB\u7167\u5FC5\u987B\u5305\u542B\u57CE\u5E02\u7F13\u5B58\u5BF9\u8C61");
  }
  if (typeof value.cityCacheVersion !== "number" || !Number.isInteger(value.cityCacheVersion) || value.cityCacheVersion < 0) {
    add("cityCacheBackup.cityCacheVersion", "\u7248\u672C\u5FC5\u987B\u662F\u975E\u8D1F\u6574\u6570");
  }
}
function validateSettings(settings) {
  const issues = [];
  const add = (field, message) => {
    issues.push({ field, message });
  };
  if (!isPlainObject2(settings)) {
    add("settings", "\u8BBE\u7F6E\u6570\u636E\u5FC5\u987B\u662F\u5BF9\u8C61");
    return issues;
  }
  validateFolderPath(settings.diaryFolder, add);
  if (typeof settings.dateFormat !== "string" || settings.dateFormat.trim().length === 0) {
    add("dateFormat", "\u5FC5\u987B\u662F\u975E\u7A7A\u5B57\u7B26\u4E32");
  } else if (hasControlCharacters(settings.dateFormat)) {
    add("dateFormat", "\u4E0D\u80FD\u5305\u542B\u63A7\u5236\u5B57\u7B26");
  }
  if (typeof settings.defaultCity !== "string") {
    add("defaultCity", "\u5FC5\u987B\u662F\u5B57\u7B26\u4E32");
  } else if (hasControlCharacters(settings.defaultCity)) {
    add("defaultCity", "\u4E0D\u80FD\u5305\u542B\u63A7\u5236\u5B57\u7B26");
  }
  const propertyKeys = [
    ["dateKey", settings.dateKey],
    ["locationKey", settings.locationKey],
    ["weatherKey", settings.weatherKey],
    ["aqiKey", settings.aqiKey]
  ];
  const seenKeys = /* @__PURE__ */ new Map();
  for (const [field, value] of propertyKeys) {
    const key = validatePropertyKey(field, value, add);
    if (key !== null) {
      const existing = seenKeys.get(key) ?? [];
      existing.push(field);
      seenKeys.set(key, existing);
    }
  }
  for (const [key, fields] of seenKeys) {
    if (fields.length > 1) {
      for (const field of fields) {
        add(field, `\u5C5E\u6027\u540D\u300C${key}\u300D\u4E0E\u53E6\u4E00\u4E2A\u5C5E\u6027\u540D\u91CD\u590D`);
      }
    }
  }
  for (const [field, value] of [
    ["weatherTemplate", settings.weatherTemplate],
    ["aqiTemplate", settings.aqiTemplate]
  ]) {
    if (typeof value !== "string" || value.trim().length === 0) {
      add(field, "\u5FC5\u987B\u662F\u975E\u7A7A\u5B57\u7B26\u4E32");
    }
  }
  if (typeof settings.autoFillOnCreate !== "boolean") {
    add("autoFillOnCreate", "\u5FC5\u987B\u662F\u5E03\u5C14\u503C");
  }
  if (typeof settings.autoFillDelayMs !== "number" || !Number.isFinite(settings.autoFillDelayMs) || !Number.isInteger(settings.autoFillDelayMs) || settings.autoFillDelayMs < DAILY_FILL_MIN_DELAY_MS || settings.autoFillDelayMs > DAILY_FILL_MAX_DELAY_MS) {
    add(
      "autoFillDelayMs",
      `\u5FC5\u987B\u662F ${DAILY_FILL_MIN_DELAY_MS} \u5230 ${DAILY_FILL_MAX_DELAY_MS} \u4E4B\u95F4\u7684\u6574\u6570`
    );
  }
  validateSavedLocations(settings.savedLocations, add);
  if (typeof settings.cityCacheVersion !== "number" || !Number.isInteger(settings.cityCacheVersion) || settings.cityCacheVersion < 0) {
    add("cityCacheVersion", "\u5FC5\u987B\u662F\u975E\u8D1F\u6574\u6570");
  }
  validateCityRecords(settings.cityRecords, add);
  validateCityAliases(settings.cityAliases, add);
  validateCityCacheBackup(settings.cityCacheBackup, add);
  return issues;
}
function assertValidSettings(settings) {
  const issues = validateSettings(settings);
  if (issues.length > 0) {
    throw new SettingsValidationError(issues);
  }
}

// src/core/noteProcessor.ts
function getFieldState(frontmatter, key) {
  const hasKey = Object.prototype.hasOwnProperty.call(frontmatter, key);
  const raw = hasKey ? frontmatter[key] : void 0;
  if (!hasKey || raw === void 0 || raw === null) {
    return { kind: "blank", text: null, raw };
  }
  if (typeof raw === "string") {
    const text = raw.trim();
    return text.length > 0 ? { kind: "text", text, raw } : { kind: "blank", text: null, raw };
  }
  if (typeof raw === "number") {
    return { kind: "number", text: null, raw };
  }
  if (typeof raw === "boolean") {
    return { kind: "boolean", text: null, raw };
  }
  return { kind: "complex", text: null, raw: stableValue(raw) };
}
function stableValue(value) {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}
function sameFieldState(left, right) {
  return left.kind === right.kind && Object.is(left.raw, right.raw);
}
function isTextValueWritable(current, original, force) {
  return (current.kind === "blank" || force && current.kind === "text") && sameFieldState(current, original);
}
var NoteWriteConflict = class extends Error {
};
function matchesSnapshotFile(app, snapshot) {
  return snapshot.file.path === snapshot.path && snapshot.file.basename === snapshot.basename && app.vault.getAbstractFileByPath(snapshot.path) === snapshot.file;
}
function createFieldResult(key, outcome, reason) {
  return { key, outcome, ...reason ? { reason } : {} };
}
function buildFields(settings, results) {
  return {
    [settings.locationKey]: results.location,
    [settings.weatherKey]: results.weather,
    [settings.aqiKey]: results.aqi
  };
}
async function fillNote(deps, file, force) {
  const { app, settings } = deps;
  assertValidSettings(settings);
  const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter ?? {};
  const dateField = getFieldState(frontmatter, settings.dateKey);
  const dateResolution = resolveNoteDate(file, frontmatter, settings);
  if (!dateResolution) {
    throw new Error(
      `\u65E0\u6CD5\u89E3\u6790\u65E5\u671F\uFF1A\u8BF7\u586B\u5199\u300C${settings.dateKey}\u300D\u5C5E\u6027\uFF0C\u6216\u8BA9\u6587\u4EF6\u540D\u7B26\u5408\u683C\u5F0F ${settings.dateFormat}`
    );
  }
  const dateISO = dateResolution;
  const notices = [];
  if (isDateBeyondAllForecastGateways(dateISO)) {
    return allGatewaysOutOfRangeResult(settings, notices);
  }
  const locationField = getFieldState(frontmatter, settings.locationKey);
  let locationName;
  if (locationField.kind === "text") {
    locationName = locationField.text;
  } else if (locationField.kind === "blank") {
    locationName = settings.defaultCity.trim();
    if (!locationName) {
      throw new Error(
        `\u7B14\u8BB0\u6CA1\u6709\u300C${settings.locationKey}\u300D\u5C5E\u6027\uFF0C\u4E14\u63D2\u4EF6\u672A\u8BBE\u7F6E\u9ED8\u8BA4\u57CE\u5E02`
      );
    }
  } else {
    throw new Error(
      `\u5730\u70B9\u5C5E\u6027\u300C${settings.locationKey}\u300D\u4E0D\u662F\u6587\u672C\uFF0C\u65E0\u6CD5\u786E\u5B9A\u57CE\u5E02`
    );
  }
  const weatherField = getFieldState(frontmatter, settings.weatherKey);
  const aqiField = getFieldState(frontmatter, settings.aqiKey);
  const snapshot = {
    file,
    path: file.path,
    basename: file.basename,
    configVersion: deps.getSettingsVersion(),
    dateField,
    locationField
  };
  const weatherFetch = shouldFetchTarget(weatherField, force);
  const aqiFetch = shouldFetchTarget(aqiField, force);
  const resolution = await resolveCityLocation(
    deps,
    locationName,
    snapshot.configVersion
  );
  if (resolution.kind === "conflict" || deps.getSettingsVersion() !== snapshot.configVersion) {
    return conflictResult(settings, notices, "\u63D2\u4EF6\u8BBE\u7F6E\u5728\u8BF7\u6C42\u671F\u95F4\u5DF2\u53D8\u5316\uFF0C\u672A\u5199\u5165");
  }
  if (resolution.kind === "skipped") {
    notices.push(`\u5DF2\u8DF3\u8FC7\u57CE\u5E02\u300C${locationName}\u300D\uFF1A${resolution.reason}`);
    return skippedResult(settings, notices, resolution.reason);
  }
  const location = resolution.location;
  const updated = [];
  let weatherText = null;
  let aqiText = null;
  let weatherFailure = null;
  let aqiFailure = null;
  let aqiMissing = null;
  if (weatherFetch) {
    try {
      const weather = await fetchWeather(location, dateISO);
      weatherText = renderTemplate(
        settings.weatherTemplate,
        weatherTemplateValues(weather)
      );
    } catch (error) {
      weatherFailure = toErrorMessage(error);
      notices.push(`\u5929\u6C14\u83B7\u53D6\u5931\u8D25\uFF1A${weatherFailure}`);
    }
  }
  if (aqiFetch) {
    try {
      const airQuality = await fetchAirQuality(location, dateISO);
      const aqi = computeDailyAqi(airQuality, dateISO);
      if (aqi.value === null) {
        aqiMissing = aqi.notes.join("\uFF1B") || "\u6CA1\u6709\u53EF\u7528\u7684\u6C61\u67D3\u7269\u6570\u636E";
        notices.push(`AQI \u4E0D\u53EF\u7528\uFF1A${aqiMissing}`);
      } else {
        aqiText = renderTemplate(settings.aqiTemplate, aqiTemplateValues(aqi));
        if (aqi.missing.length > 0) {
          notices.push(`AQI \u4E3A\u90E8\u5206\u7ED3\u679C\uFF0C\u7F3A\u9879\uFF1A${aqi.missing.join("\u3001")}`);
        } else {
          for (const note of aqi.notes) {
            notices.push(`AQI \u8BF4\u660E\uFF1A${note}`);
          }
        }
      }
    } catch (error) {
      aqiFailure = toErrorMessage(error);
      notices.push(`AQI \u83B7\u53D6\u5931\u8D25\uFF1A${aqiFailure}`);
    }
  }
  const plan = {
    location: locationField.kind === "blank" ? {
      key: settings.locationKey,
      value: locationName,
      original: locationField
    } : null,
    weather: weatherText !== null ? {
      key: settings.weatherKey,
      value: weatherText,
      original: weatherField
    } : null,
    aqi: aqiText !== null ? {
      key: settings.aqiKey,
      value: aqiText,
      original: aqiField
    } : null
  };
  const initialFields = {
    location: createFieldResult(
      settings.locationKey,
      "preserved",
      plan.location ? "\u5F85\u63D0\u4EA4" : "\u5DF2\u6709\u5730\u70B9"
    ),
    weather: createInitialTargetResult(
      settings.weatherKey,
      weatherFetch,
      weatherText,
      weatherFailure,
      weatherField
    ),
    aqi: createInitialTargetResult(
      settings.aqiKey,
      aqiFetch,
      aqiText,
      aqiFailure ?? aqiMissing,
      aqiField
    )
  };
  if (aqiMissing !== null) {
    initialFields.aqi = createFieldResult(
      settings.aqiKey,
      "missing",
      aqiMissing
    );
  }
  const hasPlannedWrite = plan.location !== null || plan.weather !== null || plan.aqi !== null;
  if (!hasPlannedWrite) {
    return finalizeFillResult(
      buildFields(settings, initialFields),
      updated,
      notices
    );
  }
  if (!matchesSnapshotFile(app, snapshot)) {
    return conflictResult(settings, notices, "\u7B14\u8BB0\u5DF2\u88AB\u5220\u9664\u6216\u91CD\u547D\u540D\uFF0C\u672A\u5199\u5165");
  }
  if (deps.getSettingsVersion() !== snapshot.configVersion) {
    return conflictResult(settings, notices, "\u63D2\u4EF6\u8BBE\u7F6E\u5728\u8BF7\u6C42\u671F\u95F4\u5DF2\u53D8\u5316\uFF0C\u672A\u5199\u5165");
  }
  const fields = buildFields(settings, {
    location: plan.location ? createFieldResult(settings.locationKey, "preserved", "\u5F85\u63D0\u4EA4") : createFieldResult(settings.locationKey, "preserved", "\u5DF2\u6709\u5730\u70B9"),
    weather: plan.weather ? createFieldResult(settings.weatherKey, "preserved", "\u5F85\u63D0\u4EA4") : initialFields.weather,
    aqi: plan.aqi ? createFieldResult(settings.aqiKey, "preserved", "\u5F85\u63D0\u4EA4") : initialFields.aqi
  });
  try {
    await app.fileManager.processFrontMatter(file, (fm) => {
      if (!matchesSnapshotFile(app, snapshot)) {
        throw new NoteWriteConflict("\u7B14\u8BB0\u5DF2\u88AB\u5220\u9664\u6216\u91CD\u547D\u540D\uFF0C\u672A\u5199\u5165");
      }
      if (deps.getSettingsVersion() !== snapshot.configVersion) {
        throw new NoteWriteConflict("\u63D2\u4EF6\u8BBE\u7F6E\u5728\u8BF7\u6C42\u671F\u95F4\u5DF2\u53D8\u5316\uFF0C\u672A\u5199\u5165");
      }
      const currentDate = getFieldState(fm, settings.dateKey);
      const currentLocation = getFieldState(fm, settings.locationKey);
      if (!sameFieldState(currentDate, snapshot.dateField)) {
        throw new NoteWriteConflict("\u7B14\u8BB0\u65E5\u671F\u5C5E\u6027\u5728\u8BF7\u6C42\u671F\u95F4\u88AB\u4FEE\u6539\uFF0C\u672A\u5199\u5165");
      }
      if (!sameFieldState(currentLocation, snapshot.locationField)) {
        throw new NoteWriteConflict("\u7B14\u8BB0\u5730\u70B9\u5C5E\u6027\u5728\u8BF7\u6C42\u671F\u95F4\u88AB\u4FEE\u6539\uFF0C\u672A\u5199\u5165");
      }
      if (plan.location) {
        fm[plan.location.key] = plan.location.value;
        updated.push(plan.location.key);
        fields[plan.location.key] = createFieldResult(plan.location.key, "written");
      }
      if (plan.weather) {
        const current = getFieldState(fm, plan.weather.key);
        if (isTextValueWritable(
          current,
          plan.weather.original,
          force
        )) {
          fm[plan.weather.key] = plan.weather.value;
          updated.push(plan.weather.key);
          fields[plan.weather.key] = createFieldResult(
            plan.weather.key,
            "written"
          );
        } else {
          fields[plan.weather.key] = createFieldResult(
            plan.weather.key,
            "conflict",
            "\u5929\u6C14\u5B57\u6BB5\u5728\u8BF7\u6C42\u671F\u95F4\u88AB\u4FEE\u6539\u6216\u7C7B\u578B\u4E0D\u652F\u6301"
          );
        }
      }
      if (plan.aqi) {
        const current = getFieldState(fm, plan.aqi.key);
        if (isTextValueWritable(current, plan.aqi.original, force)) {
          fm[plan.aqi.key] = plan.aqi.value;
          updated.push(plan.aqi.key);
          fields[plan.aqi.key] = createFieldResult(
            plan.aqi.key,
            "written"
          );
        } else {
          fields[plan.aqi.key] = createFieldResult(
            plan.aqi.key,
            "conflict",
            "AQI \u5B57\u6BB5\u5728\u8BF7\u6C42\u671F\u95F4\u88AB\u4FEE\u6539\u6216\u7C7B\u578B\u4E0D\u652F\u6301"
          );
        }
      }
      if (updated.length === 0) {
        throw new NoteWriteConflict();
      }
    });
  } catch (error) {
    if (error instanceof NoteWriteConflict) {
      if (error.message) {
        return conflictResult(settings, notices, error.message);
      }
    } else if (!matchesSnapshotFile(app, snapshot)) {
      return conflictResult(
        settings,
        notices,
        `\u7B14\u8BB0\u5DF2\u88AB\u5220\u9664\u6216\u91CD\u547D\u540D\uFF1A${toErrorMessage(error)}`
      );
    } else {
      throw error;
    }
  }
  for (const field of Object.values(fields)) {
    if (field.outcome === "conflict") {
      notices.push(`\u51B2\u7A81\uFF1A\u300C${field.key}\u300D\u5728\u8BF7\u6C42\u671F\u95F4\u88AB\u4FEE\u6539\uFF0C\u672A\u8986\u76D6`);
    }
  }
  return finalizeFillResult(fields, updated, notices);
}
function shouldFetchTarget(field, force) {
  if (field.kind === "blank") {
    return true;
  }
  if (!force) {
    return false;
  }
  return field.kind === "text";
}
function createInitialTargetResult(key, fetchRequired, text, failure, original) {
  if (text !== null) {
    return createFieldResult(key, "preserved", "\u5F85\u63D0\u4EA4");
  }
  if (failure !== null) {
    return createFieldResult(key, "failed", failure);
  }
  if (fetchRequired) {
    return createFieldResult(key, "failed", "\u6CA1\u6709\u751F\u6210\u5199\u5165\u503C");
  }
  if (original.kind === "blank") {
    return createFieldResult(key, "preserved");
  }
  if (original.kind === "text") {
    return createFieldResult(key, "preserved", "\u5DF2\u6709\u503C");
  }
  return createFieldResult(key, "preserved", "\u975E\u6587\u672C\u503C\u4E0D\u8986\u76D6");
}
function finalizeFillResult(fields, updated, notices) {
  const outcomes = Object.values(fields).map((field) => field.outcome);
  const hasFailure = outcomes.some(
    (outcome) => outcome === "failed" || outcome === "missing"
  );
  const hasConflict = outcomes.some((outcome) => outcome === "conflict");
  let status;
  const hasSkipped = outcomes.some((outcome) => outcome === "skipped");
  if (updated.length > 0) {
    status = hasFailure || hasConflict ? "partial" : "success";
  } else if (hasSkipped) {
    status = "skipped";
  } else if (hasConflict) {
    status = "conflict";
  } else if (hasFailure) {
    status = "failed";
  } else {
    status = "unchanged";
  }
  return { status, updated, fields, notices };
}
function allGatewaysOutOfRangeResult(settings, notices) {
  const weatherReason = "\u8D85\u51FA\u5929\u6C14\u9884\u62A5\u65E5\u671F\u8303\u56F4";
  const aqiReason = "\u8D85\u51FA\u7A7A\u6C14\u8D28\u91CF\u65E5\u671F\u8303\u56F4";
  notices.push(`\u5929\u6C14\u83B7\u53D6\u5931\u8D25\uFF1A${weatherReason}`, `AQI \u83B7\u53D6\u5931\u8D25\uFF1A${aqiReason}`);
  return finalizeFillResult(
    buildFields(settings, {
      location: createFieldResult(
        settings.locationKey,
        "preserved",
        "\u65E5\u671F\u8D85\u51FA\u5168\u90E8\u9884\u6D4B\u63A5\u53E3\u8303\u56F4\uFF0C\u672A\u67E5\u8BE2\u5730\u70B9"
      ),
      weather: createFieldResult(settings.weatherKey, "failed", weatherReason),
      aqi: createFieldResult(settings.aqiKey, "failed", aqiReason)
    }),
    [],
    notices
  );
}
function skippedResult(settings, notices, reason) {
  return finalizeFillResult(
    buildFields(settings, {
      location: createFieldResult(settings.locationKey, "skipped", reason),
      weather: createFieldResult(settings.weatherKey, "skipped", reason),
      aqi: createFieldResult(settings.aqiKey, "skipped", reason)
    }),
    [],
    notices
  );
}
function conflictResult(settings, notices, reason) {
  const fieldMap = buildFields(settings, {
    location: createFieldResult(settings.locationKey, "conflict", reason),
    weather: createFieldResult(settings.weatherKey, "conflict", reason),
    aqi: createFieldResult(settings.aqiKey, "conflict", reason)
  });
  if (!notices.some((notice) => notice.includes("\u51B2\u7A81"))) {
    notices.push(`\u51B2\u7A81\uFF1A${reason}`);
  }
  return {
    status: "conflict",
    updated: [],
    fields: fieldMap,
    notices
  };
}
function resolveNoteDate(file, frontmatter, settings) {
  const fromFrontmatter = parseDateValue(frontmatter[settings.dateKey]);
  if (fromFrontmatter) {
    return fromFrontmatter;
  }
  const fromFilename = window.moment(file.basename, settings.dateFormat, true);
  return fromFilename.isValid() ? fromFilename.format("YYYY-MM-DD") : null;
}
function parseDateValue(value) {
  if (value === void 0 || value === null) {
    return null;
  }
  if (value instanceof Date) {
    const parsed2 = window.moment(value);
    return parsed2.isValid() ? parsed2.format("YYYY-MM-DD") : null;
  }
  if (typeof value !== "string") {
    return null;
  }
  const text = value.trim();
  if (!text) {
    return null;
  }
  const parsed = window.moment(text, ["YYYY-MM-DD", window.moment.ISO_8601], true);
  return parsed.isValid() ? parsed.format("YYYY-MM-DD") : null;
}
async function resolveCityLocation(deps, name, configVersion) {
  if (isForbiddenObjectKey(name)) {
    throw new Error(`\u5730\u70B9\u540D\u300C${name}\u300D\u4E0D\u53EF\u7528\u4F5C\u7F13\u5B58\u952E`);
  }
  const cached = resolveCachedCity(deps.settings, name);
  if (cached) {
    return { kind: "found", location: cached };
  }
  if (deps.getSettingsVersion() !== configVersion) {
    return { kind: "conflict" };
  }
  let candidates;
  try {
    candidates = await geocodeCity(name);
  } catch (error) {
    if (deps.getSettingsVersion() !== configVersion) {
      return { kind: "conflict" };
    }
    if (error instanceof OpenMeteoError && (error.kind === "invalid-response" || error.kind === "no-data")) {
      return {
        kind: "skipped",
        reason: `\u5730\u7406\u7F16\u7801\u7ED3\u679C\u65E0\u6CD5\u89E3\u6790\uFF08${error.message}\uFF09`
      };
    }
    throw error;
  }
  if (deps.getSettingsVersion() !== configVersion) {
    return { kind: "conflict" };
  }
  if (candidates.length === 0) {
    return { kind: "skipped", reason: "\u5730\u7406\u7F16\u7801\u6CA1\u6709\u8FD4\u56DE\u5019\u9009" };
  }
  if (candidates.length > 1) {
    return {
      kind: "skipped",
      reason: `\u5730\u7406\u7F16\u7801\u8FD4\u56DE ${candidates.length} \u4E2A\u5019\u9009\uFF0C\u8BF7\u5728\u8BBE\u7F6E\u4E2D\u624B\u52A8\u9009\u62E9\u57CE\u5E02`
    };
  }
  const [first] = candidates;
  const location = {
    name: first.name || name,
    lat: first.lat,
    lon: first.lon,
    timezone: first.timezone,
    provider: CITY_PROVIDER,
    providerId: first.id,
    ...first.admin1 !== void 0 ? { admin1: first.admin1 } : {},
    ...first.country !== void 0 ? { country: first.country } : {}
  };
  const cachedLocation2 = await deps.cacheLocation(name, location, configVersion);
  if (!cachedLocation2) {
    return { kind: "conflict" };
  }
  return { kind: "found", location: cachedLocation2 };
}
function renderTemplate(template, values) {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (placeholder, key) => {
    const value = values[key];
    return value === void 0 ? placeholder : String(value);
  });
}
function weatherTemplateValues(weather) {
  return {
    condition: weather.condition,
    tmin: weather.tmin,
    tmax: weather.tmax
  };
}
function aqiTemplateValues(aqi) {
  return {
    aqi: aqi.value ?? 0,
    category: aqi.category ?? "\u672A\u77E5",
    primary: aqi.primaryPollutants.length > 0 ? aqi.primaryPollutants.join("/") : "\u65E0"
  };
}
function isFieldBlank(value) {
  if (value === void 0 || value === null) {
    return true;
  }
  if (typeof value === "string") {
    return value.trim().length === 0;
  }
  return false;
}
function toErrorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

// src/ui/citySearchModal.ts
var CitySearchModal = class extends Modal {
  constructor(app, plugin, options = {}) {
    super(app);
    this.query = "";
    this.results = [];
    this.requestToken = 0;
    this.searchTimer = null;
    this.plugin = plugin;
    this.options = options;
    this.setAsDefault = options.setAsDefault ?? true;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h2", { text: "\u641C\u7D22\u57CE\u5E02" });
    new Setting(contentEl).setName("\u57CE\u5E02\u540D").setDesc("\u652F\u6301\u4E2D\u6587\u6216\u82F1\u6587\uFF0C\u6570\u636E\u6765\u81EA Open-Meteo Geocoding\u3002").addText((text) => {
      this.inputEl = text.inputEl;
      text.setPlaceholder("\u4F8B\u5982\uFF1A\u4E0A\u6D77").onChange((value) => {
        this.query = value;
        this.scheduleSearch();
      });
      text.inputEl.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          void this.search();
        }
      });
    }).addButton((button) => {
      button.setButtonText("\u641C\u7D22").setCta().onClick(() => void this.search());
    });
    new Setting(contentEl).setName("\u540C\u65F6\u8BBE\u4E3A\u9ED8\u8BA4\u57CE\u5E02").setDesc("\u9009\u4E2D\u5019\u9009\u540E\uFF0C\u4E00\u5E76\u5199\u5165\u8BBE\u7F6E\u91CC\u7684\u9ED8\u8BA4\u57CE\u5E02\u3002").addToggle((toggle) => {
      toggle.setValue(this.setAsDefault).onChange((value) => {
        this.setAsDefault = value;
      });
    });
    this.statusEl = contentEl.createDiv({ cls: "diary-weather-city-status" });
    this.statusEl.setText("\u8F93\u5165\u57CE\u5E02\u540D\u5F00\u59CB\u641C\u7D22\u3002");
    this.resultsEl = contentEl.createDiv({ cls: "diary-weather-city-results" });
    window.setTimeout(() => this.inputEl.focus(), 0);
  }
  onClose() {
    if (this.searchTimer !== null) {
      window.clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
    this.requestToken++;
    this.contentEl.empty();
  }
  scheduleSearch() {
    if (this.searchTimer !== null) {
      window.clearTimeout(this.searchTimer);
    }
    this.searchTimer = window.setTimeout(() => {
      this.searchTimer = null;
      void this.search();
    }, 450);
  }
  async search() {
    if (this.searchTimer !== null) {
      window.clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
    const query = this.query.trim();
    if (!query) {
      this.results = [];
      this.resultsEl.empty();
      this.statusEl.setText("\u8F93\u5165\u57CE\u5E02\u540D\u5F00\u59CB\u641C\u7D22\u3002");
      return;
    }
    const token = ++this.requestToken;
    this.resultsEl.empty();
    this.statusEl.setText(`\u6B63\u5728\u641C\u7D22\u300C${query}\u300D\u2026`);
    try {
      const candidates = await geocodeCity(query);
      if (token !== this.requestToken) {
        return;
      }
      this.results = candidates;
      this.renderResults();
    } catch (error) {
      if (token !== this.requestToken) {
        return;
      }
      this.results = [];
      this.resultsEl.empty();
      this.statusEl.setText(`\u641C\u7D22\u5931\u8D25\uFF1A${toErrorMessage(error)}`);
    }
  }
  renderResults() {
    this.resultsEl.empty();
    if (this.results.length === 0) {
      this.statusEl.setText("\u6CA1\u6709\u627E\u5230\u5339\u914D\u7684\u57CE\u5E02\u3002");
      return;
    }
    this.statusEl.setText(
      this.results.length > 1 ? `\u627E\u5230 ${this.results.length} \u4E2A\u5019\u9009\uFF0C\u8BF7\u6838\u5BF9\u5730\u533A\u540E\u624B\u52A8\u9009\u62E9\u3002` : "\u627E\u5230 1 \u4E2A\u5019\u9009\uFF0C\u70B9\u51FB\u9009\u62E9\u3002"
    );
    for (const candidate of this.results) {
      const label = [candidate.name, candidate.admin1, candidate.country].filter(Boolean).join(", ");
      const button = this.resultsEl.createEl("button", {
        cls: "diary-weather-city-result"
      });
      button.createDiv({ text: label });
      button.createDiv({
        cls: "diary-weather-city-meta",
        text: `(${candidate.lat.toFixed(4)}, ${candidate.lon.toFixed(4)}) [${candidate.timezone}]`
      });
      button.addEventListener("click", () => void this.choose(candidate));
    }
  }
  async choose(candidate) {
    const key = candidate.name;
    const location = {
      name: key,
      lat: candidate.lat,
      lon: candidate.lon,
      timezone: candidate.timezone,
      provider: CITY_PROVIDER,
      providerId: candidate.id,
      ...candidate.admin1 !== void 0 ? { admin1: candidate.admin1 } : {},
      ...candidate.country !== void 0 ? { country: candidate.country } : {}
    };
    try {
      const saved = await this.plugin.saveCityChoice(location, this.setAsDefault);
      if (!saved) {
        new Notice("\u4FDD\u5B58\u57CE\u5E02\u5931\u8D25\uFF1A\u57CE\u5E02\u6570\u636E\u6216\u914D\u7F6E\u65E0\u6548\uFF0C\u6216\u8BBE\u7F6E\u5DF2\u66F4\u65B0\u3002");
        return;
      }
    } catch (error) {
      new Notice(`\u4FDD\u5B58\u57CE\u5E02\u5931\u8D25\uFF1A${toErrorMessage(error)}`);
      return;
    }
    new Notice(
      this.setAsDefault ? `\u5DF2\u7F13\u5B58\u300C${key}\u300D\u5E76\u8BBE\u4E3A\u9ED8\u8BA4\u57CE\u5E02\u3002` : `\u5DF2\u7F13\u5B58\u300C${key}\u300D\u3002`
    );
    this.options.onChanged?.();
    this.close();
  }
};

// src/ui/folderSuggest.ts
var FolderSuggest = class extends AbstractInputSuggest {
  constructor(app, inputEl, onChoose) {
    super(app, inputEl);
    this.limit = 100;
    this.onChoose = onChoose;
  }
  getSuggestions(query) {
    const needle = query.trim().toLowerCase();
    const folders = [];
    for (const file of this.app.vault.getAllLoadedFiles()) {
      if (!(file instanceof TFolder) || file.isRoot()) {
        continue;
      }
      if (file.path.split("/").some((part) => part.startsWith("."))) {
        continue;
      }
      if (needle && !file.path.toLowerCase().includes(needle)) {
        continue;
      }
      folders.push(file);
    }
    folders.sort((a, b) => {
      const aStarts = needle.length > 0 && a.path.toLowerCase().startsWith(needle);
      const bStarts = needle.length > 0 && b.path.toLowerCase().startsWith(needle);
      if (aStarts !== bStarts) {
        return aStarts ? -1 : 1;
      }
      return a.path.localeCompare(b.path, "zh");
    });
    return folders;
  }
  renderSuggestion(folder, el) {
    el.setText(folder.path);
  }
  selectSuggestion(folder) {
    this.setValue(folder.path);
    this.onChoose(folder);
    this.close();
  }
};

// src/settings.ts
var DEFAULT_SETTINGS = {
  diaryFolder: "",
  dateFormat: "YYYY-MM-DD",
  defaultCity: "",
  savedLocations: {},
  cityRecords: {},
  cityAliases: {},
  cityCacheVersion: 0,
  cityCacheBackup: null,
  dateKey: "\u65E5\u671F",
  locationKey: "\u5730\u70B9",
  weatherKey: "\u5929\u6C14",
  aqiKey: "AQI",
  weatherTemplate: "{{condition}}\uFF08{{tmin}}~{{tmax}}\u2103\uFF09",
  aqiTemplate: "{{aqi}}\uFF08{{category}}\uFF09",
  autoFillOnCreate: false,
  autoFillDelayMs: 1500
};
var DiaryWeatherSettingTab = class extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "Diary Weather & China AQI" });
    const issues = this.plugin.getSettingsIssues();
    if (issues.length > 0) {
      const warning = containerEl.createDiv({
        cls: "diary-weather-settings-error"
      });
      warning.createEl("strong", {
        text: "\u914D\u7F6E\u6709\u8BEF\uFF0C\u5929\u6C14/AQI \u5199\u5165\u5DF2\u7981\u7528\uFF1A"
      });
      const list = warning.createEl("ul");
      for (const issue of issues) {
        list.createEl("li", {
          text: `${issue.field}\uFF1A${issue.message}`
        });
      }
    }
    new Setting(containerEl).setName("\u65E5\u8BB0\u6587\u4EF6\u5939").setDesc("\u6279\u91CF\u8865\u5168\u4E0E\u65B0\u5EFA\u65E5\u8BB0\u81EA\u52A8\u586B\u5145\u7684\u76EE\u6807\u6587\u4EF6\u5939\uFF0C\u7559\u7A7A\u5219\u4EC5\u5141\u8BB8\u624B\u52A8\u547D\u4EE4\u3002").addText((text) => {
      text.setPlaceholder("\u4F8B\u5982\uFF1A20_Areas/\u65E5\u8BB0").setValue(asDisplayText(this.plugin.settings.diaryFolder)).onChange(async (value) => {
        this.plugin.settings.diaryFolder = value;
        await this.plugin.saveSettings();
      });
      new FolderSuggest(this.app, text.inputEl, (folder) => {
        this.plugin.settings.diaryFolder = folder.path;
        text.setValue(folder.path);
        void this.plugin.saveSettings();
      });
    });
    new Setting(containerEl).setName("\u9ED8\u8BA4\u57CE\u5E02").setDesc("\u7B14\u8BB0\u6CA1\u6709\u5730\u70B9\u5C5E\u6027\u65F6\u4F7F\u7528\uFF1B\u672A\u6536\u5F55\u7684\u57CE\u5E02\u4F1A\u5728\u9996\u6B21\u4F7F\u7528\u65F6\u81EA\u52A8\u67E5\u8BE2\u5E76\u7F13\u5B58\u3002").addText((text) => {
      text.setPlaceholder("\u4F8B\u5982\uFF1A\u4E0A\u6D77").setValue(asDisplayText(this.plugin.settings.defaultCity)).onChange(async (value) => {
        this.plugin.settings.defaultCity = value;
        await this.plugin.saveSettings();
      });
    }).addButton((button) => {
      button.setButtonText("\u641C\u7D22\u57CE\u5E02").onClick(() => {
        new CitySearchModal(this.app, this.plugin, {
          setAsDefault: true,
          onChanged: () => this.display()
        }).open();
      });
    });
    this.addText(
      "\u6587\u4EF6\u540D\u65E5\u671F\u683C\u5F0F",
      "\u6309 Moment.js \u683C\u5F0F\u4E25\u683C\u89E3\u6790\u6587\u4EF6\u540D\u4E2D\u7684\u65E5\u671F\u3002",
      "dateFormat",
      "YYYY-MM-DD"
    );
    containerEl.createEl("h3", { text: "Frontmatter \u5C5E\u6027\u540D" });
    this.addText("\u65E5\u671F", "\u4F18\u5148\u8BFB\u53D6\u8BE5\u5C5E\u6027\u4E2D\u7684\u65E5\u671F\u3002", "dateKey", "\u65E5\u671F");
    this.addText("\u5730\u70B9", "\u7B14\u8BB0\u4E2D\u7684\u57CE\u5E02\u540D\u3002", "locationKey", "\u5730\u70B9");
    this.addText("\u5929\u6C14", "\u5929\u6C14\u5199\u5165\u7684\u5C5E\u6027\u540D\u3002", "weatherKey", "\u5929\u6C14");
    this.addText("AQI", "AQI \u5199\u5165\u7684\u5C5E\u6027\u540D\u3002", "aqiKey", "AQI");
    containerEl.createEl("h3", { text: "\u8F93\u51FA\u6A21\u677F" });
    this.addText(
      "\u5929\u6C14\u6A21\u677F",
      "\u652F\u6301 {{condition}}\u3001{{tmin}}\u3001{{tmax}}\u3002",
      "weatherTemplate",
      "{{condition}}\uFF08{{tmin}}~{{tmax}}\u2103\uFF09"
    );
    this.addText(
      "AQI \u6A21\u677F",
      "\u652F\u6301 {{aqi}}\u3001{{category}}\u3001{{primary}}\u3002",
      "aqiTemplate",
      "{{aqi}}\uFF08{{category}}\uFF09"
    );
    containerEl.createEl("h3", { text: "\u81EA\u52A8\u586B\u5145" });
    new Setting(containerEl).setName("\u65B0\u5EFA\u65E5\u8BB0\u65F6\u81EA\u52A8\u586B\u5145").setDesc("\u4EC5\u5BF9\u65E5\u8BB0\u6587\u4EF6\u5939\u5185\u7684 .md \u6587\u4EF6\u751F\u6548\uFF1B\u9700\u8981\u5148\u586B\u5199\u65E5\u8BB0\u6587\u4EF6\u5939\u3002").addToggle((toggle) => {
      toggle.setValue(this.plugin.settings.autoFillOnCreate === true).onChange(async (value) => {
        this.plugin.settings.autoFillOnCreate = value;
        await this.plugin.saveSettings();
      });
    });
    new Setting(containerEl).setName("\u81EA\u52A8\u586B\u5145\u5EF6\u8FDF").setDesc("\u7B49\u5F85\u65E5\u8BB0\u6A21\u677F\u5199\u5165\u5B8C\u6210\u540E\u518D\u6267\u884C\uFF0C\u5355\u4F4D\u6BEB\u79D2\u3002").addSlider((slider) => {
      slider.setLimits(500, 5e3, 100).setValue(
        typeof this.plugin.settings.autoFillDelayMs === "number" && Number.isFinite(this.plugin.settings.autoFillDelayMs) ? this.plugin.settings.autoFillDelayMs : DEFAULT_SETTINGS.autoFillDelayMs
      ).setDynamicTooltip().onChange(async (value) => {
        this.plugin.settings.autoFillDelayMs = value;
        await this.plugin.saveSettings();
      });
    });
    this.renderCachedLocations(containerEl);
  }
  renderCachedLocations(containerEl) {
    containerEl.createEl("h3", { text: "\u5DF2\u7F13\u5B58\u7684\u57CE\u5E02" });
    const savedLocations = this.plugin.settings.savedLocations;
    if (typeof savedLocations !== "object" || savedLocations === null || Array.isArray(savedLocations)) {
      containerEl.createEl("p", {
        cls: "diary-weather-locations-empty",
        text: "\u57CE\u5E02\u7F13\u5B58\u683C\u5F0F\u65E0\u6548\uFF0C\u5DF2\u5728\u914D\u7F6E\u9519\u8BEF\u4E2D\u5217\u51FA\u3002"
      });
      return;
    }
    const entries = Object.entries(savedLocations).sort(
      ([a], [b]) => a.localeCompare(b, "zh")
    );
    if (entries.length === 0) {
      containerEl.createEl("p", {
        cls: "diary-weather-locations-empty",
        text: "\u6682\u65E0\u7F13\u5B58\u3002\u70B9\u51FB\u4E0A\u65B9\u300C\u641C\u7D22\u57CE\u5E02\u300D\u6DFB\u52A0\u3002"
      });
      return;
    }
    for (const [key, location] of entries) {
      const isDefault = this.plugin.settings.defaultCity === key;
      new Setting(containerEl).setName(isDefault ? `${key}\uFF08\u9ED8\u8BA4\uFF09` : key).setDesc(this.describeLocation(location)).addExtraButton((button) => {
        button.setIcon("trash-2").setTooltip("\u5220\u9664\u7F13\u5B58").onClick(async () => {
          const next = removeCityAlias(this.plugin.settings, key);
          this.plugin.settings.savedLocations = next.savedLocations;
          this.plugin.settings.cityRecords = next.cityRecords;
          this.plugin.settings.cityAliases = next.cityAliases;
          if (isDefault) {
            this.plugin.settings.defaultCity = "";
          }
          await this.plugin.saveSettings();
          this.display();
        });
      });
    }
  }
  describeLocation(location) {
    if (typeof location !== "object" || location === null) {
      return "\u65E0\u6548\u7684\u57CE\u5E02\u7F13\u5B58";
    }
    const record = location;
    const lat = typeof record.lat === "number" && Number.isFinite(record.lat) ? record.lat.toFixed(4) : "?";
    const lon = typeof record.lon === "number" && Number.isFinite(record.lon) ? record.lon.toFixed(4) : "?";
    const timezone = typeof record.timezone === "string" && record.timezone ? record.timezone : "\u672A\u77E5\u65F6\u533A";
    return `${lat}, ${lon} \xB7 ${timezone}`;
  }
  addText(name, desc, key, placeholder = "") {
    new Setting(this.containerEl).setName(name).setDesc(desc).addText((text) => {
      text.setPlaceholder(placeholder).setValue(asDisplayText(this.plugin.settings[key])).onChange(async (value) => {
        this.plugin.settings[key] = value;
        await this.plugin.saveSettings();
      });
    });
  }
};
function asDisplayText(value) {
  return typeof value === "string" ? value : String(value ?? "");
}

// src/main.ts
var BATCH_DELAY_MS = 500;
var AUTO_FILL_MIN_DELAY_MS = 500;
var AUTO_FILL_MAX_DELAY_MS = 5e3;
var METADATA_WAIT_TIMEOUT_MS = 3e3;
var METADATA_POLL_MS = 200;
function sleep(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}
function isPathInFolder(path, folder) {
  if (folder === "/") {
    return true;
  }
  return path.startsWith(`${folder}/`);
}
function isPlainObject3(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
function mergeSettingsData(data) {
  const result = {
    ...DEFAULT_SETTINGS,
    savedLocations: {}
  };
  if (!isPlainObject3(data)) {
    return result;
  }
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (!Object.prototype.hasOwnProperty.call(data, key)) {
      continue;
    }
    if (key === "savedLocations" || key === "cityRecords" || key === "cityAliases") {
      const value = data[key];
      if (isPlainObject3(value)) {
        const copy = /* @__PURE__ */ Object.create(null);
        for (const [name, entry] of Object.entries(value)) {
          copy[name] = entry;
        }
        result[key] = copy;
      } else {
        result[key] = value;
      }
    } else {
      result[key] = data[key];
    }
  }
  return result;
}
function copyMap(value) {
  return isPlainObject3(value) ? { ...value } : value;
}
function copySettings(settings) {
  return {
    ...settings,
    savedLocations: copyMap(settings.savedLocations),
    cityRecords: copyMap(settings.cityRecords),
    cityAliases: copyMap(settings.cityAliases),
    cityCacheBackup: cloneCityCacheSnapshot(settings.cityCacheBackup)
  };
}
function cachedLocation(settings, name) {
  return Object.prototype.hasOwnProperty.call(settings.savedLocations, name) ? settings.savedLocations[name] : void 0;
}
var DiaryWeatherPlugin = class extends Plugin {
  constructor() {
    super(...arguments);
    /** 记录正在处理的文件对象，重命名不会释放文件锁。 */
    this.processing = /* @__PURE__ */ new Set();
    this.settingsWrites = Promise.resolve();
    this.pendingSettingsSnapshots = /* @__PURE__ */ new Set();
    this.autoFillTimers = /* @__PURE__ */ new Set();
    this.batchRunning = false;
    this.settingsIssues = [];
    this.settingsVersion = 1;
    this.cityCacheMigrationConflicts = [];
  }
  async onload() {
    await this.loadSettings();
    this.addSettingTab(new DiaryWeatherSettingTab(this.app, this));
    this.addCommand({
      id: "fill-current-note",
      name: "\u586B\u5145\u5F53\u524D\u7B14\u8BB0\u7684\u5929\u6C14\u4E0E AQI",
      checkCallback: (checking) => this.handleCommand(checking, false)
    });
    this.addCommand({
      id: "force-refresh-current-note",
      name: "\u5F3A\u5236\u5237\u65B0\u5F53\u524D\u7B14\u8BB0\u7684\u5929\u6C14\u4E0E AQI",
      checkCallback: (checking) => this.handleCommand(checking, true)
    });
    this.addCommand({
      id: "fill-diary-folder",
      name: "\u6279\u91CF\u8865\u5168\u65E5\u8BB0\u6587\u4EF6\u5939\u7F3A\u5931\u7684\u5929\u6C14\u4E0E AQI",
      callback: () => void this.runBatch()
    });
    this.registerEvent(
      this.app.vault.on("create", (file) => this.handleFileCreated(file))
    );
    this.register(() => {
      for (const timer of this.autoFillTimers) {
        window.clearTimeout(timer);
      }
      this.autoFillTimers.clear();
    });
    if (this.settingsIssues.length > 0) {
      new Notice(
        "\u914D\u7F6E\u6709\u8BEF\uFF0C\u5929\u6C14/AQI \u5199\u5165\u5DF2\u7981\u7528\u3002\u8BF7\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u4FEE\u590D\u540E\u91CD\u8BD5\u3002"
      );
    }
  }
  getSettingsIssues() {
    return this.settingsIssues.map((issue) => ({ ...issue }));
  }
  getSettingsVersion() {
    return this.settingsVersion;
  }
  handleCommand(checking, force) {
    const file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== "md") {
      return false;
    }
    if (!checking) {
      void this.runFill(file, force);
    }
    return true;
  }
  handleFileCreated(file) {
    if (this.settingsIssues.length > 0) {
      return;
    }
    if (!this.settings.autoFillOnCreate) {
      return;
    }
    if (!(file instanceof TFile) || file.extension !== "md") {
      return;
    }
    const folder = this.getDiaryFolderPath();
    if (!folder || !isPathInFolder(file.path, folder)) {
      return;
    }
    const delay = Math.min(
      AUTO_FILL_MAX_DELAY_MS,
      Math.max(AUTO_FILL_MIN_DELAY_MS, this.settings.autoFillDelayMs)
    );
    const timer = window.setTimeout(() => {
      this.autoFillTimers.delete(timer);
      void this.autoFillCreatedFile(file);
    }, delay);
    this.autoFillTimers.add(timer);
  }
  async autoFillCreatedFile(file) {
    if (this.settingsIssues.length > 0 || !this.settings.autoFillOnCreate) {
      return;
    }
    const folder = this.getDiaryFolderPath();
    if (!folder || !isPathInFolder(file.path, folder)) {
      return;
    }
    if (!(this.app.vault.getAbstractFileByPath(file.path) instanceof TFile)) {
      return;
    }
    if (!await this.waitForMetadataCache(file)) {
      console.warn(
        `[Diary Weather] ${file.path}: \u5143\u6570\u636E\u7F13\u5B58\u672A\u5C31\u7EEA\uFF0C\u8DF3\u8FC7\u81EA\u52A8\u586B\u5145`
      );
      return;
    }
    await this.runFill(file, false);
  }
  async waitForMetadataCache(file) {
    const deadline = Date.now() + METADATA_WAIT_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (this.app.metadataCache.getFileCache(file)) {
        return true;
      }
      await sleep(METADATA_POLL_MS);
    }
    return this.app.metadataCache.getFileCache(file) !== null;
  }
  async runFill(file, force, quiet = false) {
    if (this.processing.has(file)) {
      if (!quiet) {
        new Notice("\u8BE5\u7B14\u8BB0\u6B63\u5728\u5904\u7406\u4E2D\uFF0C\u8BF7\u7A0D\u5019\u3002");
      }
      return "busy";
    }
    if (this.settingsIssues.length > 0) {
      if (!quiet) {
        new Notice("\u914D\u7F6E\u6709\u8BEF\uFF0C\u5929\u6C14/AQI \u5199\u5165\u5DF2\u7981\u7528\u3002\u8BF7\u5148\u5728\u8BBE\u7F6E\u9875\u4FEE\u590D\u3002");
      }
      return "failed";
    }
    this.processing.add(file);
    try {
      const result = await fillNote(
        {
          app: this.app,
          settings: this.settings,
          cacheLocation: (name, location, version) => this.cacheLocation(name, location, version),
          getSettingsVersion: () => this.getSettingsVersion()
        },
        file,
        force
      );
      if (quiet) {
        for (const notice of result.notices) {
          console.warn(`[Diary Weather] ${file.path}: ${notice}`);
        }
      } else {
        for (const notice of result.notices) {
          new Notice(notice);
        }
        if (result.updated.length > 0) {
          new Notice(`\u5DF2\u5199\u5165\uFF1A${result.updated.join("\u3001")}`);
        } else if (result.status === "unchanged" && result.notices.length === 0) {
          new Notice("\u5929\u6C14\u4E0E AQI \u5DF2\u6709\u5185\u5BB9\uFF0C\u65E0\u9700\u66F4\u65B0\u3002");
        }
      }
      return result.status;
    } catch (error) {
      if (quiet) {
        console.error(
          `[Diary Weather] ${file.path}: ${toErrorMessage(error)}`
        );
      } else {
        new Notice(`\u5929\u6C14/AQI \u586B\u5145\u5931\u8D25\uFF1A${toErrorMessage(error)}`);
      }
      return "failed";
    } finally {
      this.processing.delete(file);
    }
  }
  async runBatch() {
    if (this.settingsIssues.length > 0) {
      new Notice("\u914D\u7F6E\u6709\u8BEF\uFF0C\u6279\u91CF\u8865\u5168\u5DF2\u53D6\u6D88\u3002\u8BF7\u5148\u5728\u8BBE\u7F6E\u9875\u4FEE\u590D\u3002");
      return;
    }
    const issues = validateSettings(this.settings);
    if (issues.length > 0) {
      this.settingsIssues = issues;
      new Notice(
        `\u914D\u7F6E\u6709\u8BEF\uFF0C\u6279\u91CF\u8865\u5168\u5DF2\u53D6\u6D88\uFF1A${issues.map((issue) => `${issue.field}\uFF1A${issue.message}`).join("\uFF1B")}`
      );
      return;
    }
    const folder = this.getDiaryFolderPath();
    if (!folder) {
      new Notice("\u8BF7\u5148\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u586B\u5199\u65E5\u8BB0\u6587\u4EF6\u5939\u3002");
      return;
    }
    if (this.batchRunning) {
      new Notice("\u6279\u91CF\u8865\u5168\u6B63\u5728\u8FDB\u884C\u4E2D\uFF0C\u8BF7\u7A0D\u5019\u3002");
      return;
    }
    const files = this.collectBatchFiles(folder);
    if (files.length === 0) {
      new Notice("\u65E5\u8BB0\u6587\u4EF6\u5939\u91CC\u6CA1\u6709\u9700\u8981\u8865\u5168\u7684\u7B14\u8BB0\u3002");
      return;
    }
    this.batchRunning = true;
    const progress = new Notice(`\u6B63\u5728\u8865\u5168\uFF1A0/${files.length}\u2026`, 0);
    let success = 0;
    let partial = 0;
    let failed2 = 0;
    let conflict = 0;
    let skipped = 0;
    let unchanged = 0;
    let cancelled = 0;
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        progress.setMessage(`\u6B63\u5728\u8865\u5168\uFF1A${i + 1}/${files.length}\u2026`);
        const status = await this.runFill(file, false, true);
        if (status === "success") {
          success++;
        } else if (status === "partial") {
          partial++;
        } else if (status === "failed") {
          failed2++;
        } else if (status === "conflict") {
          conflict++;
        } else if (status === "busy") {
          skipped++;
        } else if (status === "unchanged") {
          unchanged++;
        } else if (status === "cancelled") {
          cancelled++;
        } else if (status === "skipped") {
          skipped++;
        }
        if (i < files.length - 1) {
          await sleep(BATCH_DELAY_MS);
        }
      }
    } finally {
      this.batchRunning = false;
      progress.hide();
    }
    new Notice(
      `\u6279\u91CF\u8865\u5168\u5B8C\u6210\uFF1A\u6210\u529F ${success} \u7BC7\uFF0C\u90E8\u5206 ${partial} \u7BC7\uFF0C\u5931\u8D25 ${failed2} \u7BC7\uFF0C\u51B2\u7A81 ${conflict} \u7BC7\uFF0C\u8DF3\u8FC7 ${skipped} \u7BC7\uFF0C\u53D6\u6D88 ${cancelled} \u7BC7\uFF0C\u65E0\u9700\u66F4\u65B0 ${unchanged} \u7BC7\u3002`,
      8e3
    );
  }
  collectBatchFiles(folder) {
    const { dateFormat, weatherKey, aqiKey } = this.settings;
    const files = [];
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (!isPathInFolder(file.path, folder)) {
        continue;
      }
      if (!window.moment(file.basename, dateFormat, true).isValid()) {
        continue;
      }
      const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
      const weatherBlank = isFieldBlank(frontmatter?.[weatherKey]);
      const aqiBlank = isFieldBlank(frontmatter?.[aqiKey]);
      if (!weatherBlank && !aqiBlank) {
        continue;
      }
      files.push(file);
    }
    files.sort((a, b) => a.path.localeCompare(b.path));
    return files;
  }
  getDiaryFolderPath() {
    const raw = this.settings.diaryFolder.trim();
    if (!raw) {
      return null;
    }
    const normalized = normalizePath(raw);
    if (normalized === "/") {
      return "/";
    }
    return normalized.replace(/^\/+/, "").replace(/\/+$/, "");
  }
  async loadSettings() {
    const data = await this.loadData();
    this.settingsIssues = [];
    if (data !== null && !isPlainObject3(data)) {
      this.settingsIssues.push({
        field: "settings",
        message: "\u8BBE\u7F6E\u6570\u636E\u5FC5\u987B\u662F\u5BF9\u8C61"
      });
    }
    this.settings = mergeSettingsData(data);
    await this.migrateCityCache();
    this.settingsIssues.push(...validateSettings(this.settings));
    this.settingsVersion = 1;
  }
  /**
   * 一次性迁移旧 savedLocations 到 provider 身份记录 + 别名索引。
   * 迁移前快照写入 cityCacheBackup；写入失败时保留原设置并报告错误。
   * 只处理插件自身的城市缓存，不触碰任何笔记。
   */
  async migrateCityCache() {
    if (validateSettings(this.settings).length > 0) {
      return;
    }
    const plan = planCityMigration(this.settings);
    this.cityCacheMigrationConflicts = plan.conflicts;
    if (!plan.applied) {
      return;
    }
    const before = copySettings(this.settings);
    Object.assign(this.settings, plan.next);
    try {
      await this.saveData(copySettings(this.settings));
    } catch (error) {
      Object.assign(this.settings, before);
      this.settingsIssues.push({
        field: "cityCache",
        message: `\u57CE\u5E02\u7F13\u5B58\u8FC1\u79FB\u5931\u8D25\uFF0C\u5DF2\u4FDD\u7559\u539F\u6570\u636E\uFF1A${toErrorMessage(error)}`
      });
      try {
        await this.saveData(copySettings(before));
      } catch {
      }
    }
  }
  getCityCacheMigrationConflicts() {
    return [...this.cityCacheMigrationConflicts];
  }
  /** 恢复迁移前快照；仅用于城市缓存字段，不触碰笔记。 */
  async rollbackCityCacheMigration() {
    const restored = rollbackCityCache(this.settings);
    if (!restored) {
      return false;
    }
    const before = copySettings(this.settings);
    Object.assign(this.settings, restored);
    const issues = validateSettings(this.settings);
    if (issues.length > 0) {
      Object.assign(this.settings, before);
      return false;
    }
    try {
      await this.saveData(copySettings(this.settings));
    } catch {
      Object.assign(this.settings, before);
      return false;
    }
    this.settingsVersion++;
    this.settingsIssues = issues;
    return true;
  }
  /** 设置页调用：先递增配置版本，再校验；无效时不覆盖已有 data.json。 */
  async saveSettings() {
    this.settingsVersion++;
    this.settingsIssues = validateSettings(this.settings);
    if (this.settingsIssues.length > 0) {
      return false;
    }
    await this.enqueueSettingsSnapshot((snapshot) => this.saveData(snapshot));
    return true;
  }
  async saveCityChoice(location, setAsDefault) {
    if (!isPlainObject3(this.settings.savedLocations) || !isPlainObject3(this.settings.cityRecords) || !isPlainObject3(this.settings.cityAliases)) {
      return false;
    }
    const change = { name: location.name, location, setAsDefault };
    const next = withCitySelection(this.settings, {
      alias: change.name,
      location,
      setAsDefault
    });
    if (validateSettings(next).length > 0) {
      return false;
    }
    this.settingsVersion++;
    await this.enqueueSettingsSnapshot(async (snapshot) => {
      await this.persistCity(snapshot, change);
      this.settingsIssues = validateSettings(this.settings);
      this.settingsVersion++;
    });
    return true;
  }
  enqueueSettingsSnapshot(write) {
    const snapshot = copySettings(this.settings);
    this.pendingSettingsSnapshots.add(snapshot);
    return this.enqueueSettingsWrite(() => {
      this.pendingSettingsSnapshots.delete(snapshot);
      return write(snapshot);
    });
  }
  enqueueSettingsWrite(write) {
    const result = this.settingsWrites.then(write);
    this.settingsWrites = result.then(() => void 0, () => void 0);
    return result;
  }
  /** 过期任务不会启动自动缓存写入，且不能用已提交缓存继续写笔记。 */
  cacheLocation(name, location, version) {
    return this.enqueueSettingsWrite(async () => {
      if (version !== this.settingsVersion) {
        return null;
      }
      const existing = cachedLocation(this.settings, name);
      if (existing) {
        return existing;
      }
      await this.persistCity(copySettings(this.settings), { name, location, setAsDefault: false });
      return version === this.settingsVersion ? location : null;
    });
  }
  async persistCity(before, change) {
    const snapshot = withCitySelection(before, {
      alias: change.name,
      location: change.location,
      setAsDefault: change.setAsDefault
    });
    assertValidSettings(snapshot);
    await this.saveData(snapshot);
    const record = cityRecordFromLocation(change.name, change.location);
    const key = cityIdentityKey(record);
    const previousLocation = cachedLocation(before, change.name);
    let mergeLocation = true;
    let mergeDefault = change.setAsDefault;
    for (const settings of [...this.pendingSettingsSnapshots, this.settings]) {
      mergeLocation &&= isPlainObject3(settings.savedLocations) && cachedLocation(settings, change.name) === previousLocation;
      if (mergeLocation) {
        settings.savedLocations = {
          ...settings.savedLocations,
          [change.name]: cityLocationFromRecord(record)
        };
        if (isPlainObject3(settings.cityRecords)) {
          settings.cityRecords = { ...settings.cityRecords };
          Object.defineProperty(settings.cityRecords, key, {
            value: record,
            enumerable: true,
            configurable: true,
            writable: true
          });
        }
        if (isPlainObject3(settings.cityAliases)) {
          settings.cityAliases = { ...settings.cityAliases };
          Object.defineProperty(settings.cityAliases, change.name, {
            value: key,
            enumerable: true,
            configurable: true,
            writable: true
          });
        }
        settings.cityCacheVersion = Math.max(
          settings.cityCacheVersion ?? 0,
          1
        );
      }
      mergeDefault &&= settings.defaultCity === before.defaultCity;
      if (mergeDefault) {
        settings.defaultCity = change.name;
      }
    }
  }
};

// test/harness/clock.ts
var import_moment = __toESM(require_moment());
var FakeClock = class {
  constructor(start) {
    this.nextId = 1;
    this.timers = /* @__PURE__ */ new Map();
    this.current = typeof start === "number" ? start : start.getTime();
    const clock = this;
    this.moment = new Proxy(import_moment.default, {
      apply(target, thisArg, argArray) {
        if (argArray.length === 0) {
          return Reflect.apply(target, thisArg, [clock.current]);
        }
        return Reflect.apply(target, thisArg, argArray);
      }
    });
  }
  now() {
    return this.current;
  }
  setTimeout(fn, delay = 0) {
    const id = this.nextId++;
    this.timers.set(id, {
      id,
      at: this.current + Math.max(0, delay),
      fn
    });
    return id;
  }
  clearTimeout(id) {
    this.timers.delete(id);
  }
  pendingTimers() {
    return this.timers.size;
  }
  /** Run due timers in chronological order, then move the clock forward. */
  advance(ms) {
    const target = this.current + ms;
    for (; ; ) {
      let next;
      for (const timer of this.timers.values()) {
        if (timer.at > target) {
          continue;
        }
        if (!next || timer.at < next.at || timer.at === next.at && timer.id < next.id) {
          next = timer;
        }
      }
      if (!next) {
        break;
      }
      this.timers.delete(next.id);
      this.current = next.at;
      next.fn();
    }
    this.current = target;
  }
};
function installWindow(clock) {
  globalThis.window = {
    moment: clock.moment,
    setTimeout: (fn, ms) => clock.setTimeout(fn, ms),
    clearTimeout: (id) => clock.clearTimeout(id)
  };
}

// test/harness/fixtures.ts
var SHANGHAI = {
  name: "\u4E0A\u6D77",
  lat: 31.22222,
  lon: 121.45806,
  timezone: "Asia/Shanghai"
};
var SHANGHAI_API_LOCATION = {
  latitude: 31.25,
  longitude: 121.5,
  timezone: SHANGHAI.timezone,
  utc_offset_seconds: 28800
};
function weatherResponse(dateISO, fixture = {}) {
  return {
    ...SHANGHAI_API_LOCATION,
    daily_units: {
      time: "iso8601",
      weather_code: "wmo code",
      temperature_2m_max: "\xB0C",
      temperature_2m_min: "\xB0C"
    },
    daily: {
      time: [dateISO],
      weather_code: [fixture.code ?? 0],
      temperature_2m_max: [fixture.tmax ?? 10.4],
      temperature_2m_min: [fixture.tmin ?? 1.2]
    }
  };
}
function airQualityResponse(dateISO, pm25 = 35) {
  const times = Array.from(
    { length: 24 },
    (_, hour) => `${dateISO}T${String(hour).padStart(2, "0")}:00`
  );
  const zeros = times.map(() => 0);
  return {
    ...SHANGHAI_API_LOCATION,
    hourly: {
      time: times,
      pm2_5: times.map(() => pm25),
      pm10: zeros,
      sulphur_dioxide: zeros,
      nitrogen_dioxide: zeros,
      carbon_monoxide: zeros,
      ozone: zeros
    },
    hourly_units: {
      time: "iso8601",
      pm2_5: "\xB5g/m\xB3",
      pm10: "\xB5g/m\xB3",
      sulphur_dioxide: "\xB5g/m\xB3",
      nitrogen_dioxide: "\xB5g/m\xB3",
      carbon_monoxide: "mg/m\xB3",
      ozone: "\xB5g/m\xB3"
    }
  };
}
function startDateOf(url) {
  return new URL(url).searchParams.get("start_date") ?? "";
}
var TestRequests = class {
  constructor() {
    this.calls = [];
    /** Number of handler invocations currently awaiting a response. */
    this.active = 0;
    /** Peak concurrent handler invocations observed by this harness. */
    this.maxActive = 0;
    this.handler = async () => {
      throw new Error("Unexpected request in test");
    };
  }
  install() {
    resetRequestQueue();
    configureRequestQueue({ maxAttempts: 1, cacheTtlMs: 0, circuitFailureThreshold: 0 });
    this.active = 0;
    this.maxActive = 0;
    globalThis.__requestUrl = async (options) => {
      this.calls.push(options.url);
      this.active++;
      this.maxActive = Math.max(this.maxActive, this.active);
      try {
        const response = await this.handler(options.url);
        return {
          status: response.status ?? 200,
          headers: response.headers ?? {},
          get json() {
            return response.json;
          }
        };
      } finally {
        this.active--;
      }
    };
  }
  weatherCalls() {
    return this.calls.filter(
      (url) => url.includes("open-meteo.com") && !url.includes("air-quality") && !url.includes("geocoding")
    );
  }
  airCalls() {
    return this.calls.filter((url) => url.includes("air-quality"));
  }
  geoCalls() {
    return this.calls.filter((url) => url.includes("geocoding"));
  }
};

// test/harness/syntheticVault.ts
var SyntheticVault = class {
  constructor() {
    this.records = /* @__PURE__ */ new Map();
    this.createListeners = [];
  }
  createFile(path, frontmatter = {}, content = "") {
    const file = new TFile(path);
    this.records.set(path, {
      file,
      frontmatter: { ...frontmatter },
      content
    });
    return file;
  }
  record(path) {
    const record = this.records.get(path);
    if (!record) {
      throw new Error(`Synthetic file not found: ${path}`);
    }
    return record;
  }
  frontmatter(path) {
    return { ...this.record(path).frontmatter };
  }
  setFrontmatter(path, frontmatter) {
    this.record(path).frontmatter = { ...frontmatter };
  }
  content(path) {
    return this.record(path).content;
  }
  deleteFile(path) {
    return this.records.delete(path);
  }
  renameFile(oldPath, newPath) {
    const record = this.record(oldPath);
    this.records.delete(oldPath);
    const file = record.file;
    const name = newPath.split("/").pop() ?? newPath;
    const dot = name.lastIndexOf(".");
    file.path = newPath;
    file.name = name;
    file.basename = dot > 0 ? name.slice(0, dot) : name;
    file.extension = dot > 0 ? name.slice(dot + 1) : "";
    this.records.set(newPath, record);
    return record.file;
  }
  getFileCache(file) {
    const record = this.records.get(file.path);
    if (!record) {
      return null;
    }
    return { frontmatter: { ...record.frontmatter } };
  }
  async processFrontMatter(file, mutate) {
    const record = this.record(file.path);
    const next = { ...record.frontmatter };
    mutate(next);
    record.frontmatter = next;
  }
  getMarkdownFiles() {
    return Array.from(this.records.values()).map((record) => record.file).filter((file) => file.extension === "md");
  }
  getAbstractFileByPath(path) {
    return this.records.get(path)?.file ?? null;
  }
  on(event, listener) {
    if (event === "create") {
      this.createListeners.push(listener);
    }
    return { event, listener };
  }
  emitCreate(file) {
    for (const listener of this.createListeners) {
      listener(file);
    }
  }
  createApp(activeFile) {
    const app = {
      vault: {
        on: (event, listener) => this.on(event, listener),
        getMarkdownFiles: () => this.getMarkdownFiles(),
        getAbstractFileByPath: (path) => this.getAbstractFileByPath(path)
      },
      metadataCache: {
        getFileCache: (file) => this.getFileCache(file)
      },
      fileManager: {
        processFrontMatter: (file, mutate) => this.processFrontMatter(file, mutate)
      },
      workspace: {
        getActiveFile: () => activeFile ?? null
      }
    };
    return app;
  }
};

// test/harness/deferred.ts
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// ../../diary-g3-resume-evidence/repro/repro.ts
var assert = (cond, msg) => {
  if (!cond) {
    throw new Error("assertion failed: " + msg);
  }
};
var pass = 0;
var fail = 0;
var failures = [];
var observations = [];
async function check(name, fn) {
  try {
    await fn();
    pass++;
    console.log(`PASS  ${name}`);
  } catch (error) {
    fail++;
    const message = error instanceof Error ? error.message : String(error);
    failures.push(`${name} :: ${message}`);
    console.log(`FAIL  ${name} :: ${message}`);
  }
}
function observe(name, detail) {
  observations.push(`${name} :: ${detail}`);
  console.log(`OBS   ${name} :: ${detail}`);
}
var tick = () => new Promise((resolve) => setImmediate(resolve));
async function advance(clock, ms, chunk = 25) {
  let remaining = ms;
  while (remaining > 0) {
    const step = Math.min(chunk, remaining);
    clock.advance(step);
    remaining -= step;
    await tick();
  }
  await tick();
}
function setupRequests(now = Date.UTC(2024, 0, 2, 2)) {
  const clock = new FakeClock(now);
  installWindow(clock);
  const requests = new TestRequests();
  requests.install();
  return { clock, requests };
}
function weatherAt(date, timezone = "Asia/Shanghai", offset = 28800) {
  const base = weatherResponse(date);
  return {
    ...base,
    latitude: 31.25,
    longitude: 121.5,
    timezone,
    utc_offset_seconds: offset
  };
}
function airAt(date, timezone = "Asia/Shanghai", offset = 28800) {
  const base = airQualityResponse(date);
  return {
    ...base,
    latitude: 31.25,
    longitude: 121.5,
    timezone,
    utc_offset_seconds: offset
  };
}
var ok = (value) => ({ result: Promise.resolve(value), settled: Promise.resolve() });
var failed = (error) => {
  const result = Promise.reject(error);
  result.catch(() => void 0);
  return { result, settled: Promise.resolve() };
};
async function groupDateRanges() {
  await check("weather window is local/UTC-bounded at +15 days while AQI stops at +6", async () => {
    const { clock, requests } = setupRequests(Date.UTC(2024, 0, 2, 2));
    requests.handler = async (url) => ({
      json: url.includes("air-quality") ? airAt(startDateOf(url)) : weatherAt(startDateOf(url))
    });
    assert((await fetchWeather(SHANGHAI, "2024-01-17")).tmax === 10, "weather +15 accepted");
    await assertRejects(fetchWeather(SHANGHAI, "2024-01-18"), "date-out-of-range", "weather +16 rejected");
    assert((await fetchAirQuality(SHANGHAI, "2024-01-08")).times.length === 24, "AQI +6 accepted");
    await assertRejects(fetchAirQuality(SHANGHAI, "2024-01-09"), "date-out-of-range", "AQI +7 rejected");
    assert((await fetchWeather(SHANGHAI, "2024-01-09")).tmax === 10, "weather +7 accepted");
    void clock;
  });
  await check("archive lower bounds: weather 1940-01-01, air quality 2013-01-01", async () => {
    const { requests } = setupRequests(Date.UTC(2024, 0, 2, 2));
    requests.handler = async (url) => ({
      json: url.includes("air-quality") ? airAt(startDateOf(url)) : weatherAt(startDateOf(url))
    });
    await assertRejects(fetchWeather(SHANGHAI, "1939-12-31"), "date-out-of-range", "weather <1940");
    await assertRejects(fetchAirQuality(SHANGHAI, "2012-12-31"), "date-out-of-range", "AQI <2013");
    assert((await fetchWeather(SHANGHAI, "1950-01-01")).tmax === 10, "weather 1950 archive");
    assert((await fetchAirQuality(SHANGHAI, "2013-01-01")).times.length === 24, "AQI 2013 archive");
  });
}
async function assertRejects(promise, kind, label) {
  try {
    await promise;
  } catch (error) {
    if (!(error instanceof OpenMeteoError)) {
      throw new Error(`${label}: expected OpenMeteoError, got ${String(error)}`);
    }
    if (error.kind !== kind) {
      throw new Error(`${label}: expected kind ${kind}, got ${error.kind}`);
    }
    return error;
  }
  throw new Error(`${label}: expected rejection`);
}
async function groupHttpValidation() {
  await check("HTTP 400 is never retried and reports one attempt", async () => {
    const { requests } = setupRequests();
    requests.handler = async () => ({ status: 400, json: { reason: "PRIVATE_BODY" } });
    const error = await assertRejects(fetchWeather(SHANGHAI, "2024-01-02"), "http", "400");
    assert(error.status === 400, "status 400 kept");
    assert(error.attempts === 1, `attempts ${error.attempts}`);
    assert(requests.calls.length === 1, "one network call");
    assert(!error.message.includes("PRIVATE_BODY"), "no provider body in message");
  });
  await check("HTTP 500 retries up to the configured bound and keeps status/attempts", async () => {
    const { clock, requests } = setupRequests();
    configureRequestQueue({ maxAttempts: 3, baseBackoffMs: 10, maxBackoffMs: 50, jitterRatio: 0 });
    requests.handler = async () => ({ status: 500, json: { reason: "PRIVATE_BODY" } });
    const outcome = fetchWeather(SHANGHAI, "2024-01-02").then(
      (value) => ({ ok: true, value }),
      (error) => ({ ok: false, error })
    );
    await tick();
    await advance(clock, 200);
    const result = await outcome;
    assert(!result.ok, "must fail");
    if (!result.ok) {
      assert(result.error instanceof OpenMeteoError, "OpenMeteoError");
      assert(result.error.kind === "http" && result.error.status === 500, "status 500");
      assert(result.error.attempts === 3, `attempts ${result.error.attempts}`);
      assert(!result.error.message.includes("PRIVATE_BODY"), "no provider body");
    }
    assert(requests.calls.length === 3, `calls ${requests.calls.length}`);
  });
  await check("429 Retry-After seconds delays retry and pauses the whole queue", async () => {
    const { clock, requests } = setupRequests();
    configureRequestQueue({ maxConcurrency: 2, maxAttempts: 2, jitterRatio: 0 });
    let dateAttempts = 0;
    requests.handler = async (url) => {
      if (url.includes("start_date=2024-01-02")) {
        dateAttempts++;
        return dateAttempts === 1 ? { status: 429, headers: { "Retry-After": "2" }, json: {} } : { json: weatherAt("2024-01-02") };
      }
      return { json: weatherAt("2024-01-03") };
    };
    const first = fetchWeather(SHANGHAI, "2024-01-02").then(
      (v) => ({ ok: true, v }),
      (e) => ({ ok: false, e })
    );
    await tick();
    assert(requests.calls.length === 1, "one call before pause");
    const second = fetchWeather(SHANGHAI, "2024-01-03").then(
      (v) => ({ ok: true, v }),
      (e) => ({ ok: false, e })
    );
    await tick();
    assert(requests.calls.length === 1, "unrelated request paused by 429");
    await advance(clock, 1999);
    assert(requests.calls.length === 1, "still paused at 1999ms");
    await advance(clock, 1);
    assert(requests.calls.length === 3, `dispatched retry + other at 2000ms (got ${requests.calls.length})`);
    assert((await first).ok && (await second).ok, "both succeed");
  });
  await check("429 Retry-After HTTP-date is honoured", async () => {
    const { clock, requests } = setupRequests();
    configureRequestQueue({ maxAttempts: 2, jitterRatio: 0 });
    const retryAt = new Date(clock.now() + 3e3).toUTCString();
    let attempt = 0;
    requests.handler = async () => {
      attempt++;
      return attempt === 1 ? { status: 429, headers: { "Retry-After": retryAt }, json: {} } : { json: weatherAt("2024-01-02") };
    };
    const outcome = fetchWeather(SHANGHAI, "2024-01-02").then(
      (v) => ({ ok: true, v }),
      (e) => ({ ok: false, e })
    );
    await tick();
    assert(requests.calls.length === 1, "one call");
    await advance(clock, 2999);
    assert(requests.calls.length === 1, "not yet");
    await advance(clock, 1);
    assert(requests.calls.length === 2, "retried on HTTP date");
    assert((await outcome).ok, "succeeded");
  });
  await check("malformed JSON / upstream error envelope are structural errors without body leakage", async () => {
    const { requests } = setupRequests();
    requests.handler = async () => ({
      get json() {
        throw new SyntaxError("PRIVATE_BODY");
      }
    });
    let error = await assertRejects(fetchWeather(SHANGHAI, "2024-01-02"), "invalid-response", "bad JSON");
    assert(!error.message.includes("PRIVATE_BODY"), "no JSON body leak");
    requests.handler = async () => ({ json: { ...weatherAt("2024-01-02"), error: true, reason: "PRIVATE_REASON" } });
    error = await assertRejects(fetchWeather(SHANGHAI, "2024-01-02"), "invalid-response", "error envelope");
    assert(!error.message.includes("PRIVATE_REASON"), "no reason leak");
    requests.handler = async () => ({ json: void 0 });
    await assertRejects(fetchWeather(SHANGHAI, "2024-01-02"), "invalid-response", "undefined JSON");
  });
  await check("weather structure/units/date arrays are validated", async () => {
    const { requests } = setupRequests();
    const good = weatherAt("2024-01-02");
    const badBodies = [
      { ...good, latitude: 91 },
      { ...good, daily_units: { ...good.daily_units, temperature_2m_max: "\xB0F" } },
      { ...good, daily: { ...good.daily, time: ["2024-01-03"] } },
      { ...good, daily: { ...good.daily, temperature_2m_min: [] } },
      { ...good, daily: { ...good.daily, weather_code: [1.5] } },
      { ...good, daily: { ...good.daily, temperature_2m_max: [Infinity] } },
      { ...good, timezone: "Asia/Tokyo" },
      { ...good, utc_offset_seconds: 36e3 }
    ];
    for (const bad of badBodies) {
      requests.handler = async () => ({ json: bad });
      const kind = bad.timezone !== good.timezone || bad.utc_offset_seconds !== good.utc_offset_seconds ? "unsupported-local-time" : "invalid-response";
      await assertRejects(fetchWeather(SHANGHAI, "2024-01-02"), kind, "bad weather");
    }
  });
  await check("AQI timestamps, lengths and units are validated; missing hours stay allowed", async () => {
    const { requests } = setupRequests();
    const good = airAt("2024-01-02");
    const badBodies = [
      { ...good, hourly: { ...good.hourly, time: [`2024-01-02T00:00`, `2024-01-02T00:00`] } },
      { ...good, hourly: { ...good.hourly, time: [`2024-01-02T01:00`, `2024-01-02T00:00`] } },
      { ...good, hourly: { ...good.hourly, time: [`2024-01-02T00:00`, `2024-01-02T00:00:00.5`] } },
      { ...good, hourly: { ...good.hourly, time: [`2024-01-02T00:00`, `2024-01-03T01:00`] } },
      { ...good, hourly: { ...good.hourly, time: [`2024-01-02T24:00`] } },
      { ...good, hourly: { ...good.hourly, pm2_5: [0] } },
      { ...good, hourly: { ...good.hourly, pm2_5: [0, "1"] } },
      { ...good, hourly_units: { ...good.hourly_units, pm2_5: "mg/m\xB2" } },
      { ...good, hourly_units: { ...good.hourly_units, pm2_5: "\u03BCg/m2" } }
    ];
    for (const bad of badBodies) {
      requests.handler = async () => ({ json: bad });
      await assertRejects(fetchAirQuality(SHANGHAI, "2024-01-02"), "invalid-response", "bad AQI payload");
    }
    requests.handler = async () => {
      const body = airAt("2024-01-02");
      const hourly = { ...body.hourly };
      for (const key of Object.keys(hourly)) {
        hourly[key] = hourly[key].filter((_, i) => i !== 5);
      }
      return { json: { ...body, hourly } };
    };
    const parsed = await fetchAirQuality(SHANGHAI, "2024-01-02");
    assert(parsed.times.length === 23, `missing hour accepted (${parsed.times.length})`);
    requests.handler = async () => {
      const body = airAt("2024-01-02");
      const hourly = { ...body.hourly };
      for (const key of Object.keys(hourly)) {
        if (key !== "time") hourly[key] = hourly.time.map(() => null);
      }
      return { json: { ...body, hourly } };
    };
    await assertRejects(fetchAirQuality(SHANGHAI, "2024-01-02"), "no-data", "all-null AQI");
  });
  await check("geocoding validates integer provider id, coordinates and timezone", async () => {
    const { requests } = setupRequests();
    const city = { id: 1796236, name: "\u4E0A\u6D77", latitude: 31.2, longitude: 121.5, timezone: "Asia/Shanghai" };
    requests.handler = async () => ({ json: { results: [city] } });
    const [candidate] = await geocodeCity("\u4E0A\u6D77");
    assert(candidate.id === 1796236, "id preserved");
    for (const bad of [
      { results: {} },
      { results: [{ ...city, id: void 0 }] },
      { results: [{ ...city, id: "1796236" }] },
      { results: [{ ...city, id: 1.5 }] },
      { results: [{ ...city, longitude: -181 }] },
      { results: [{ ...city, timezone: "Bad/Timezone" }] }
    ]) {
      requests.handler = async () => ({ json: bad });
      await assertRejects(geocodeCity("\u4E0A\u6D77"), "invalid-response", "bad geocoding");
    }
    requests.handler = async () => ({ json: { results: [{ ...city, timezone: void 0 }] } });
    assert((await geocodeCity("\u4E0A\u6D77")).length === 0, "missing timezone candidate dropped");
  });
}
async function groupTimezone() {
  await check("device TZ does not affect archive routing; location TZ does", async () => {
    const { requests } = setupRequests(Date.UTC(2024, 0, 2, 20));
    requests.handler = async (url) => ({ json: weatherAt(startDateOf(url)) });
    await fetchWeather(SHANGHAI, "2023-12-29");
    await fetchWeather(SHANGHAI, "2023-12-28");
    assert(new URL(requests.calls[0]).hostname === "api.open-meteo.com", "today-5 uses forecast");
    assert(new URL(requests.calls[1]).hostname === "archive-api.open-meteo.com", "today-6 uses archive");
  });
  await check("23h/25h DST days are refused before any network request", async () => {
    const { requests } = setupRequests(Date.UTC(2024, 2, 10, 16));
    const ny = { name: "\u7EBD\u7EA6", lat: 40.7, lon: -74, timezone: "America/New_York" };
    await assertRejects(fetchWeather(ny, "2024-03-10"), "unsupported-local-time", "23h day");
    await assertRejects(fetchAirQuality(ny, "2024-03-10"), "unsupported-local-time", "23h day AQI");
    assert(requests.calls.length === 0, "no network for 23h day");
    const { requests: requests2 } = setupRequests(Date.UTC(2026, 10, 1, 16));
    const havana = { name: "\u54C8\u74E6\u90A3", lat: 23.11, lon: -82.37, timezone: "America/Havana" };
    await assertRejects(fetchWeather(havana, "2026-11-01"), "unsupported-local-time", "25h day");
    assert(requests2.calls.length === 0, "no network for 25h day");
    requests2.handler = async (url) => ({
      json: url.includes("air-quality") ? airAt("2026-10-31", "America/Havana", -14400) : weatherAt("2026-10-31", "America/Havana", -14400)
    });
    assert((await fetchWeather(havana, "2026-10-31")).tmax === 10, "adjacent 24h day accepted");
  });
  await check("location date wins over device/UTC date at the +14 boundary", async () => {
    const kiritimati = { name: "Kiritimati", lat: 1.87, lon: -157.4, timezone: "Pacific/Kiritimati" };
    const { requests } = setupRequests(Date.UTC(2024, 0, 2, 20));
    requests.handler = async (url2) => ({ json: weatherAt(startDateOf(url2), "Pacific/Kiritimati", 50400) });
    assert((await fetchWeather(kiritimati, "2024-01-17")).tmax === 10, "local +14 accepted");
    await assertRejects(fetchWeather(kiritimati, "2024-01-18"), "date-out-of-range", "local +15 rejected");
    const url = new URL(requests.calls[0]);
    assert(url.searchParams.get("timezone") === "Pacific/Kiritimati", "timezone param from location");
  });
}
async function groupQueue() {
  await check("queue never exceeds maxConcurrency (2) across five jobs", async () => {
    const clock = new FakeClock(0);
    installWindow(clock);
    const queue = new RequestQueue({ maxConcurrency: 2, maxAttempts: 1, cacheTtlMs: 0 });
    const gates = Array.from({ length: 5 }, () => deferred());
    let active = 0;
    let peak = 0;
    const runs = gates.map(
      (gate, i) => queue.run(`k${i}`, () => {
        active++;
        peak = Math.max(peak, active);
        return {
          result: gate.promise.then((v) => {
            active--;
            return v;
          }),
          settled: Promise.resolve()
        };
      })
    );
    await tick();
    assert(peak === 2, `peak ${peak}`);
    for (let i = 0; i < gates.length; i++) {
      gates[i].resolve(String(i));
      await tick();
    }
    assert(peak === 2, `final peak ${peak}`);
    assert((await Promise.all(runs)).length === 5, "all resolved");
  });
  await check("timed-out request keeps its slot until the late response settles", async () => {
    const { clock, requests } = setupRequests();
    configureRequestQueue({ maxConcurrency: 1, maxAttempts: 3 });
    const late = deferred();
    requests.handler = (url) => url.includes("start_date=2024-01-02") ? late.promise : Promise.resolve({ json: weatherAt("2024-01-03") });
    const first = fetchWeather(SHANGHAI, "2024-01-02").then(
      (v) => ({ ok: true, v }),
      (e) => ({ ok: false, e })
    );
    await tick();
    assert(requests.calls.length === 1, "first dispatched");
    await advance(clock, 15e3);
    const timedOut = await first;
    assert(!timedOut.ok && timedOut.e instanceof OpenMeteoError && timedOut.e.kind === "timeout", "timeout error");
    assert(timedOut.ok === false && timedOut.e.attempts === 1, "timeout not retried");
    const second = fetchWeather(SHANGHAI, "2024-01-03");
    await tick();
    assert(requests.calls.length === 1, "late call still holds the only slot");
    late.resolve({ json: weatherAt("2024-01-02") });
    await tick();
    assert(requests.calls.length === 2, "second dispatched after late settle");
    assert((await second).tmax === 10, "second succeeds");
  });
  await check("identical in-flight requests are deduplicated", async () => {
    const { requests } = setupRequests();
    requests.handler = async () => ({ json: weatherAt("2024-01-02") });
    const [a, b] = await Promise.all([
      fetchWeather(SHANGHAI, "2024-01-02"),
      fetchWeather(SHANGHAI, "2024-01-02")
    ]);
    assert(a.tmax === 10 && b.tmax === 10, "same value");
    assert(requests.calls.length === 1, `one call (${requests.calls.length})`);
  });
  await check("successful responses cache for TTL and LRU-evict at capacity", async () => {
    const clock = new FakeClock(0);
    installWindow(clock);
    const queue = new RequestQueue({ maxConcurrency: 1, cacheTtlMs: 1e3, cacheMaxEntries: 2 });
    const calls = /* @__PURE__ */ new Map();
    const factory = (key) => () => {
      calls.set(key, (calls.get(key) ?? 0) + 1);
      return ok(`${key}:${calls.get(key)}`);
    };
    assert(await queue.run("a", factory("a")) === "a:1", "a first");
    assert(await queue.run("b", factory("b")) === "b:1", "b first");
    assert(await queue.run("a", factory("a")) === "a:1", "a cached");
    assert(await queue.run("c", factory("c")) === "c:1", "c inserted");
    assert(await queue.run("a", factory("a")) === "a:1", "a survives LRU");
    assert(await queue.run("b", factory("b")) === "b:2", "b was evicted");
    clock.advance(1e3);
    await tick();
    assert(await queue.run("a", factory("a")) === "a:2", "a expired at TTL");
  });
  await check("failed responses are never cached", async () => {
    const queue = new RequestQueue({ maxConcurrency: 1, cacheTtlMs: 1e4, maxAttempts: 1 });
    let calls = 0;
    await assertQueueRejects(queue.run("k", () => {
      calls++;
      return failed(new Error("boom"));
    }), "boom", "first failure");
    assert(await queue.run("k", () => {
      calls++;
      return ok(7);
    }) === 7, "second succeeds");
    assert(calls === 2, `two calls (${calls})`);
  });
  await check("abort cancels only the logical waiter; in-flight slot survives", async () => {
    const clock = new FakeClock(0);
    installWindow(clock);
    const queue = new RequestQueue({ maxConcurrency: 1, maxAttempts: 1 });
    const gate = deferred();
    let calls = 0;
    const controller = new AbortController();
    const first = queue.run("first", () => {
      calls++;
      return { result: gate.promise, settled: gate.promise.then(() => void 0, () => void 0) };
    }, { signal: controller.signal });
    await tick();
    controller.abort();
    await assertQueueRejects(first, /逻辑/, "cancel message");
    const second = queue.run("second", () => {
      calls++;
      return ok(9);
    });
    await tick();
    assert(calls === 1, "slot still held");
    gate.resolve(1);
    await tick();
    assert(calls === 2, "next job dispatched");
    assert(await second === 9, "second result");
  });
}
async function assertQueueRejects(promise, pattern, label) {
  try {
    await promise;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const matched = typeof pattern === "string" ? message.includes(pattern) : pattern.test(message);
    if (!matched) {
      throw new Error(`${label}: message ${message} did not match ${String(pattern)}`);
    }
    return;
  }
  throw new Error(`${label}: expected rejection`);
}
var BEIJING = {
  id: 1816670,
  name: "\u671D\u9633",
  lat: 39.9219,
  lon: 116.4436,
  timezone: "Asia/Shanghai",
  admin1: "\u5317\u4EAC\u5E02",
  country: "\u4E2D\u56FD"
};
var CHANGCHUN = {
  id: 2038180,
  name: "\u671D\u9633",
  lat: 43.8333,
  lon: 125.2884,
  timezone: "Asia/Shanghai",
  admin1: "\u5409\u6797\u7701",
  country: "\u4E2D\u56FD"
};
function makeLocation(c) {
  return {
    name: c.name,
    lat: c.lat,
    lon: c.lon,
    timezone: c.timezone,
    provider: CITY_PROVIDER,
    providerId: c.id,
    admin1: c.admin1,
    country: c.country
  };
}
function fillHarness(frontmatter, settings) {
  installWindow(new FakeClock(new Date(2024, 0, 2, 12, 0, 0)));
  const requests = new TestRequests();
  requests.install();
  const vault = new SyntheticVault();
  const file = vault.createFile("2024-01-01.md", frontmatter);
  const cacheCalls = { value: 0 };
  const deps = {
    app: vault.createApp(file),
    settings,
    cacheLocation: async (_name, location) => {
      cacheCalls.value++;
      return location;
    },
    getSettingsVersion: () => 1
  };
  return { requests, vault, file, deps, cacheCalls };
}
async function groupCity() {
  await check("same-name cities keep distinct provider identities and aliases re-point", async () => {
    const vault = new SyntheticVault();
    const plugin = new DiaryWeatherPlugin(vault.createApp(), {});
    const saved = { value: null };
    plugin.loadData = async () => null;
    plugin.saveData = async (data) => {
      saved.value = structuredClone(data);
    };
    await plugin.onload();
    const modal = new CitySearchModal(
      plugin.app,
      plugin,
      { setAsDefault: false }
    );
    await modal.choose(BEIJING);
    await modal.choose(CHANGCHUN);
    const records = Object.values(plugin.settings.cityRecords);
    assert(records.length === 2, `two records (${records.length})`);
    const ids = records.map((r) => r.providerId).sort();
    assert(ids[0] === 1816670 && ids[1] === 2038180, `ids ${ids}`);
    const aliasKey = plugin.settings.cityAliases["\u671D\u9633"];
    assert(plugin.settings.cityRecords[aliasKey].providerId === 2038180, "alias points to latest");
    const oldKey = cityIdentityKey(makeLocation(BEIJING));
    assert(plugin.settings.cityRecords[oldKey].providerId === 1816670, "old record preserved");
    assert(resolveCachedCity(plugin.settings, "\u671D\u9633")?.lat === 43.8333, "resolve latest");
  });
  await check("background fill skips multi-candidate geocoding with zero cache/network/writes", async () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      savedLocations: {},
      cityRecords: {},
      cityAliases: {},
      cityCacheVersion: 1
    };
    const h = fillHarness({ \u65E5\u671F: "2024-01-01", \u5730\u70B9: "\u671D\u9633" }, settings);
    h.requests.handler = async (url) => url.includes("geocoding") ? { json: { results: [BEIJING, CHANGCHUN] } } : { json: url.includes("air-quality") ? airAt(startDateOf(url)) : weatherAt(startDateOf(url)) };
    const result = await fillNote(h.deps, h.file, false);
    assert(result.status === "skipped", `status ${result.status}`);
    assert(result.updated.length === 0, "no writes");
    assert(h.cacheCalls.value === 0, "no cache");
    assert(h.requests.weatherCalls().length === 0 && h.requests.airCalls().length === 0, "no data requests");
    assert(JSON.stringify(h.vault.frontmatter(h.file.path)) === JSON.stringify({ \u65E5\u671F: "2024-01-01", \u5730\u70B9: "\u671D\u9633" }), "frontmatter untouched");
  });
  await check("single background candidate caches provider identity and then reuses it", async () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      savedLocations: {},
      cityRecords: {},
      cityAliases: {},
      cityCacheVersion: 1
    };
    const h = fillHarness({ \u65E5\u671F: "2024-01-01", \u5730\u70B9: "\u4E0A\u6D77" }, settings);
    h.requests.handler = async (url) => {
      if (url.includes("geocoding")) {
        return {
          json: {
            results: [{ id: 1796236, name: "\u4E0A\u6D77", latitude: 31.2222, longitude: 121.4581, timezone: "Asia/Shanghai", admin1: "\u4E0A\u6D77\u5E02", country: "\u4E2D\u56FD" }]
          }
        };
      }
      return { json: url.includes("air-quality") ? airAt(startDateOf(url)) : weatherAt(startDateOf(url)) };
    };
    const result = await fillNote(h.deps, h.file, false);
    assert(result.status === "success", `status ${result.status}`);
    assert(h.cacheCalls.value === 1, "cached once");
  });
  await check("legacy migration is idempotent, writes a backup and keeps old keys readable", () => {
    const legacy = {
      ...DEFAULT_SETTINGS,
      savedLocations: { \u4E0A\u6D77: { ...SHANGHAI } }
    };
    const first = planCityMigration(legacy);
    assert(first.applied && first.next.cityCacheVersion === 1, "first migration applied");
    assert(first.next.cityCacheBackup?.savedLocations["\u4E0A\u6D77"].lat === 31.22222, "backup snapshot");
    const applied = { ...legacy, ...first.next };
    const second = planCityMigration(applied);
    assert(!second.applied, "second plan is a no-op");
    assert(resolveCachedCity(applied, "\u4E0A\u6D77")?.lat === 31.22222, "old key readable");
    const rolled = rollbackCityCache(applied);
    assert(rolled && rolled.cityCacheVersion === 0 && rolled.cityCacheBackup === null, "rollback works");
  });
  await check("migration conflict keeps the existing mapping", () => {
    const existing = {
      provider: CITY_PROVIDER,
      providerId: 999,
      name: "\u4E0A\u6D77",
      lat: 30,
      lon: 120,
      timezone: "Asia/Shanghai"
    };
    const key = cityIdentityKey(existing);
    const legacy = {
      ...DEFAULT_SETTINGS,
      savedLocations: { \u4E0A\u6D77: { ...SHANGHAI } },
      cityRecords: { [key]: existing },
      cityAliases: { \u4E0A\u6D77: key }
    };
    const plan = planCityMigration(legacy);
    assert(plan.next.cityAliases["\u4E0A\u6D77"] === key, "alias preserved");
    assert(plan.conflicts.some((c) => c.includes("\u4E0A\u6D77")), "conflict reported");
  });
  await check("legacy cache without provider id validates and fills offline", async () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      savedLocations: { \u4E0A\u6D77: { ...SHANGHAI } },
      cityCacheVersion: 1
    };
    assert(validateSettings(settings).length === 0, "legacy settings valid");
    const h = fillHarness({ \u65E5\u671F: "2024-01-01", \u5730\u70B9: "\u4E0A\u6D77" }, settings);
    h.requests.handler = async (url) => ({
      json: url.includes("air-quality") ? airAt(startDateOf(url)) : weatherAt(startDateOf(url))
    });
    const result = await fillNote(h.deps, h.file, false);
    assert(result.status === "success", `status ${result.status}`);
    assert(h.requests.geoCalls().length === 0, "no geocoding for legacy cache");
  });
}
async function groupPrivacy() {
  await check("all requests target the four fixed HTTPS hosts only", async () => {
    const { requests } = setupRequests(Date.UTC(2024, 0, 2, 2));
    requests.handler = async (url) => ({
      json: url.includes("geocoding") ? { results: [{ id: 1, name: "\u4E0A\u6D77", latitude: 31.2, longitude: 121.5, timezone: "Asia/Shanghai" }] } : url.includes("air-quality") ? airAt(startDateOf(url)) : weatherAt(startDateOf(url))
    });
    await geocodeCity("\u4E0A\u6D77");
    await fetchWeather(SHANGHAI, "2024-01-02");
    await fetchAirQuality(SHANGHAI, "2024-01-02");
    const allowed = /* @__PURE__ */ new Set([
      "geocoding-api.open-meteo.com",
      "api.open-meteo.com",
      "archive-api.open-meteo.com",
      "air-quality-api.open-meteo.com"
    ]);
    for (const raw of requests.calls) {
      const url = new URL(raw);
      assert(url.protocol === "https:", `https only: ${url.protocol}`);
      assert(allowed.has(url.hostname), `allowed host: ${url.hostname}`);
    }
  });
  await check("errors do not leak coordinates, URLs or provider body", async () => {
    const { requests } = setupRequests();
    const lat = 12.345678;
    const lon = 98.765432;
    const city = { name: "SECRET_CITY", lat, lon, timezone: "Asia/Shanghai" };
    const bodies = [];
    requests.handler = async () => {
      throw new Error("https://api.open-meteo.com/v1/forecast?latitude=12.345678&longitude=98.765432");
    };
    try {
      await fetchWeather(city, "2024-01-02");
    } catch (error) {
      assert(error instanceof OpenMeteoError, "network error kind");
      bodies.push(error.message);
    }
    requests.handler = async () => ({ status: 500, json: { reason: "PRIVATE_BODY" } });
    try {
      await fetchWeather(city, "2024-01-02");
    } catch (error) {
      bodies.push(error.message);
    }
    requests.handler = async () => ({
      json: { ...weatherAt("2024-01-02"), latitude: 91, reason: "PRIVATE_BODY" }
    });
    try {
      await fetchWeather(city, "2024-01-02");
    } catch (error) {
      bodies.push(error.message);
    }
    for (const message of bodies) {
      assert(!message.includes("12.345678") && !message.includes("98.765432"), `coordinate leak: ${message}`);
      assert(!message.includes("SECRET_CITY"), `city leak: ${message}`);
      assert(!message.includes("open-meteo.com"), `URL leak: ${message}`);
      assert(!message.includes("PRIVATE_BODY"), `body leak: ${message}`);
    }
  });
}
function aqiPayload(dateISO, pm25) {
  const times = Array.from({ length: 24 }, (_, h) => `${dateISO}T${String(h).padStart(2, "0")}:00`);
  const zeros = times.map(() => 0);
  return {
    times,
    series: {
      pm2_5: times.map(() => pm25),
      pm10: zeros,
      sulphur_dioxide: zeros,
      nitrogen_dioxide: zeros,
      carbon_monoxide: zeros,
      ozone: zeros
    },
    units: {
      pm2_5: "\u03BCg/m\xB3",
      pm10: "\u03BCg/m\xB3",
      sulphur_dioxide: "\u03BCg/m\xB3",
      nitrogen_dioxide: "\u03BCg/m\xB3",
      carbon_monoxide: "mg/m\xB3",
      ozone: "\u03BCg/m\xB3"
    }
  };
}
async function groupRegression() {
  await check("AQI standard switch and PM2.5 75 boundary are unchanged", () => {
    assert(standardForDate("2026-02-28") === "HJ 633-2012", "2026-02-28 old");
    assert(standardForDate("2026-03-01") === "HJ 633-2026", "2026-03-01 new");
    const neu = computeDailyAqi(aqiPayload("2026-03-01", 75), "2026-03-01");
    const old = computeDailyAqi(aqiPayload("2024-01-02", 75), "2024-01-02");
    assert(neu.value === 114, `new AQI ${neu.value}`);
    assert(old.value === 100, `old AQI ${old.value}`);
  });
  await check("settings validation still rejects dangerous/duplicate keys", () => {
    const forbidden = validateSettings({ ...DEFAULT_SETTINGS, dateKey: "__proto__" });
    assert(forbidden.some((i) => i.field === "dateKey"), "dangerous key rejected");
    const duplicate = validateSettings({ ...DEFAULT_SETTINGS, weatherKey: DEFAULT_SETTINGS.dateKey });
    assert(duplicate.some((i) => i.field === "weatherKey" || i.field === "dateKey"), "duplicate key rejected");
  });
}
async function createPlugin(loaded, saveImpl) {
  const vault = new SyntheticVault();
  const plugin = new DiaryWeatherPlugin(vault.createApp(), {});
  const saved = { value: null };
  plugin.loadData = async () => structuredClone(loaded);
  plugin.saveData = async (data) => {
    saved.value = structuredClone(data);
    if (saveImpl) {
      await saveImpl(data);
    }
  };
  await plugin.onload();
  return { plugin, saved, vault };
}
async function groupDeferredMigration() {
  await check("fix + reload still migrates (normal deferred path)", async () => {
    const raw2 = {
      dateKey: "",
      savedLocations: { \u4E0A\u6D77: { ...SHANGHAI } }
    };
    const { plugin: plugin2, saved: saved2 } = await createPlugin(raw2);
    assert(saved2.value === null, "migration deferred while settings invalid");
    assert(plugin2.settings.cityCacheVersion === 0, "version stays 0");
    plugin2.settings.dateKey = "\u65E5\u671F";
    assert(await plugin2.saveSettings() === true, "settings fixed and saved");
    const persisted2 = saved2.value;
    const second = await createPlugin(persisted2);
    assert(second.plugin.settings.cityCacheVersion === 1, "reload migrates");
    assert(second.plugin.settings.cityCacheBackup !== null, "reload writes backup");
    assert("\u4E0A\u6D77" in second.plugin.settings.cityAliases, "legacy alias migrated on reload");
  });
  const raw = {
    dateKey: "",
    savedLocations: { \u4E0A\u6D77: { ...SHANGHAI } }
  };
  const { plugin, saved } = await createPlugin(raw);
  plugin.settings.dateKey = "\u65E5\u671F";
  assert(await plugin.saveSettings() === true, "settings fixed");
  assert(await plugin.saveCityChoice(makeLocation(BEIJING), false) === true, "city selected");
  const persisted = saved.value;
  const version = persisted.cityCacheVersion;
  const backup = persisted.cityCacheBackup;
  const aliasKeys = Object.keys(persisted.cityAliases ?? {});
  const oldReadable = resolveCachedCity(persisted, "\u4E0A\u6D77") !== void 0;
  const reloaded = await createPlugin(persisted);
  const rollbackAfterReload = await reloaded.plugin.rollbackCityCacheMigration();
  observe(
    "deferred migration bypassed by same-session city selection",
    `version=${version} backup=${backup === null ? "null" : "present"} cityAliases=${JSON.stringify(aliasKeys)} \u4E0A\u6D77-readable=${oldReadable} reload-writes=${reloaded.saved.value === null} rollback=${rollbackAfterReload}`
  );
  assert(version === 1, "version was forced to 1");
  assert(backup === null, "no backup snapshot");
  assert(!aliasKeys.includes("\u4E0A\u6D77"), "legacy alias not migrated");
  assert(oldReadable, "old key still readable (no data loss)");
  assert(reloaded.saved.value === null, "reload performs no migration write");
  assert(rollbackAfterReload === false, "rollback unavailable after reload");
}
async function main() {
  console.log(`# G3 independent reproduction; TZ=${process.env.TZ ?? "(unset)"}`);
  console.log(`# node ${process.version}`);
  await groupDateRanges();
  await groupHttpValidation();
  await groupTimezone();
  await groupQueue();
  await groupCity();
  await groupPrivacy();
  await groupRegression();
  await groupDeferredMigration();
  console.log(`SUMMARY pass=${pass} fail=${fail} observations=${observations.length}`);
  if (failures.length > 0) {
    console.log("FAILURES:");
    for (const failure of failures) console.log(`  - ${failure}`);
  }
  if (observations.length > 0) {
    console.log("OBSERVATIONS:");
    for (const observation of observations) console.log(`  - ${observation}`);
  }
  process.exitCode = fail === 0 ? 0 : 1;
}
void main();
/*! Bundled license information:

moment/moment.js:
  (*! moment.js *)
  (*! version : 2.31.0 *)
  (*! authors : Tim Wood, Iskren Chernev, Moment.js contributors *)
  (*! license : MIT *)
  (*! momentjs.com *)
*/
