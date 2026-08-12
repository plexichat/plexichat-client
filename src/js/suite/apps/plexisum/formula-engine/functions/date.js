/**
 * Date Functions
 * 
 * DATE, YEAR, MONTH, DAY, DAYS, EOMONTH, EDATE, WEEKDAY, WEEKNUM
 * NETWORKDAYS, WORKDAY, TODAY, NOW, HOUR, MINUTE, SECOND
 */

import { toNumber, toText, ErrorCodes } from '../evaluator.js';

// Excel epoch (December 30, 1899)
const EXCEL_EPOCH = new Date(1899, 11, 30);
const MS_PER_DAY = 86400000;

// Convert Excel serial to Date
function serialToDate(serial) {
    return new Date(EXCEL_EPOCH.getTime() + serial * MS_PER_DAY);
}

// Convert Date to Excel serial
function dateToSerial(date) {
    return Math.floor((date.getTime() - EXCEL_EPOCH.getTime()) / MS_PER_DAY);
}

// Get days in month
function getDaysInMonth(year, month) {
    return new Date(year, month + 1, 0).getDate();
}

export const DateFunctions = {
    /**
     * DATE(year, month, day)
     */
    DATE: (args) => {
        if (args.length !== 3) throw new Error(ErrorCodes.VALUE);
        
        let year = toNumber(args[0]);
        let month = toNumber(args[1]);
        const day = toNumber(args[2]);
        
        // Normalize month overflow (Excel behavior)
        if (month > 12) {
            year += Math.floor((month - 1) / 12);
            month = ((month - 1) % 12) + 1;
        }
        
        // Create date and get serial
        const date = new Date(year, month - 1, day);
        return dateToSerial(date);
    },
    
    /**
     * YEAR(serial_number)
     */
    YEAR: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const date = serialToDate(toNumber(args[0]));
        return date.getFullYear();
    },
    
    /**
     * MONTH(serial_number)
     */
    MONTH: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const date = serialToDate(toNumber(args[0]));
        return date.getMonth() + 1;
    },
    
    /**
     * DAY(serial_number)
     */
    DAY: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const date = serialToDate(toNumber(args[0]));
        return date.getDate();
    },
    
    /**
     * DAYS(end_date, start_date)
     */
    DAYS: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const end = toNumber(args[0]);
        const start = toNumber(args[1]);
        return end - start;
    },
    
    /**
     * EOMONTH(start_date, months)
     */
    EOMONTH: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        
        const startDate = serialToDate(toNumber(args[0]));
        const months = toNumber(args[1]);
        
        let month = startDate.getMonth() + months;
        const year = startDate.getFullYear() + Math.floor(month / 12);
        month = month % 12;
        
        // Get last day of month
        const lastDay = getDaysInMonth(year, month);
        const endDate = new Date(year, month, lastDay);
        
        return dateToSerial(endDate);
    },
    
    /**
     * EDATE(start_date, months)
     */
    EDATE: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        
        const startDate = serialToDate(toNumber(args[0]));
        const months = toNumber(args[1]);
        
        let month = startDate.getMonth() + months;
        const year = startDate.getFullYear() + Math.floor(month / 12);
        month = month % 12;
        
        const day = Math.min(startDate.getDate(), getDaysInMonth(year, month));
        const endDate = new Date(year, month, day);
        
        return dateToSerial(endDate);
    },
    
    /**
     * WEEKDAY(serial_number, [return_type])
     */
    WEEKDAY: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        
        const date = serialToDate(toNumber(args[0]));
        const returnType = args.length === 2 ? toNumber(args[1]) : 1;
        
        const weekday = date.getDay(); // 0 = Sunday, 6 = Saturday
        
        // Adjust based on return type
        switch (returnType) {
            case 1: // 1 = Sunday, 7 = Saturday
                return weekday === 0 ? 7 : weekday;
            case 2: // 1 = Monday, 7 = Sunday
                return weekday === 0 ? 7 : weekday;
            case 3: // 0 = Monday, 6 = Sunday
                return weekday === 0 ? 6 : weekday - 1;
            default:
                return weekday;
        }
    },
    
    /**
     * WEEKNUM(serial_number, [return_type])
     */
    WEEKNUM: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        
        const date = serialToDate(toNumber(args[0]));
        
        // Get ISO week number
        const d = new Date(date);
        d.setHours(0, 0, 0, 0);
        d.setDate(d.getDate() + 3 - (d.getDay() + 6) % 7);
        const week1 = new Date(d.getFullYear(), 0, 4);
        
        return 1 + Math.round(((d.getTime() - week1.getTime()) / 86400000 - 3 + (week1.getDay() + 6) % 7) / 7);
    },
    
    /**
     * NETWORKDAYS(start_date, end_date, [holidays])
     */
    NETWORKDAYS: (args) => {
        if (args.length < 2 || args.length > 3) throw new Error(ErrorCodes.VALUE);
        
        const startDate = serialToDate(toNumber(args[0]));
        const endDate = serialToDate(toNumber(args[1]));
        
        let count = 0;
        const current = new Date(startDate);
        
        while (current <= endDate) {
            const day = current.getDay();
            if (day !== 0 && day !== 6) { // Not Sunday or Saturday
                count++;
            }
            current.setDate(current.getDate() + 1);
        }
        
        return count;
    },
    
    /**
     * WORKDAY(start_date, days, [holidays])
     */
    WORKDAY: (args) => {
        if (args.length < 2 || args.length > 3) throw new Error(ErrorCodes.VALUE);
        
        const startDate = serialToDate(toNumber(args[0]));
        let days = toNumber(args[1]);
        
        const current = new Date(startDate);
        
        while (days > 0) {
            current.setDate(current.getDate() + 1);
            const day = current.getDay();
            if (day !== 0 && day !== 6) { // Not Sunday or Saturday
                days--;
            }
        }
        
        return dateToSerial(current);
    },
    
    /**
     * TODAY()
     */
    TODAY: () => {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        return dateToSerial(today);
    },
    
    /**
     * NOW()
     */
    NOW: () => {
        return dateToSerial(new Date());
    },
    
    /**
     * HOUR(serial_number)
     */
    HOUR: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const date = serialToDate(toNumber(args[0]));
        return date.getHours();
    },
    
    /**
     * MINUTE(serial_number)
     */
    MINUTE: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const date = serialToDate(toNumber(args[0]));
        return date.getMinutes();
    },
    
    /**
     * SECOND(serial_number)
     */
    SECOND: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const date = serialToDate(toNumber(args[0]));
        return date.getSeconds();
    },
    
    /**
     * TIME(hour, minute, second)
     */
    TIME: (args) => {
        if (args.length !== 3) throw new Error(ErrorCodes.VALUE);
        
        const hour = toNumber(args[0]);
        const minute = toNumber(args[1]);
        const second = toNumber(args[2]);
        
        // Return as fraction of day
        return (hour * 3600 + minute * 60 + second) / 86400;
    },
    
    /**
     * DATEVALUE(date_text)
     */
    DATEVALUE: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        
        const text = toText(args[0]);
        const date = new Date(text);
        
        if (isNaN(date.getTime())) throw new Error(ErrorCodes.VALUE);
        
        return dateToSerial(date);
    }
};
