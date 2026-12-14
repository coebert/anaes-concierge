export const TABLES={
 staff:[["id","Doctor ID"],["name","Doctor"],["cohort","Rota group"],["fte","FTE"],["weeklyHours","Actual hours/week"],["periodHours","Period work-hour budget"],["leaveCredit","Annual leave credit hours"],["referenceLeaveDays","Prospective leave adjustment days"],["daysOff","Fixed days off (Mon=1)"],["codes","Eligible codes (LD,N,D)"],["from","Available from"],["to","Available through"]],
 absences:[["personId","Doctor ID"],["type","Type"],["from","From"],["to","Through"],["status","Status"],["start","Study start"],["end","Study finish"]],
 fixed:[["personId","Doctor ID"],["date","Date"],["code","Code"],["start","Start"],["end","Finish"],["breakMinutes","Paid break minutes"],["onCall","On call"],["covers","Counts towards cover"]],
 holidays:[["date","Date"],["name","Bank holiday"]]
};
export const blankRow=table=>Object.fromEntries(TABLES[table].map(([key])=>[key,""]));
export const DEFAULTS={startDate:"",endDate:"",fullTimeWeeklyHours:46,dayStart:"08:00",dayEnd:"20:30",nightStart:"20:00",nightEnd:"08:30",normalStart:"08:00",normalEnd:"17:00",fullCycle:false,boundaryConfirmed:false,availabilityConfirmed:false,budgetsConfirmed:false,holidaysConfirmed:false,fillNormalDays:true,referenceConfirmed:false,staff:[],absences:[],fixed:[],holidays:[]};
export const SETTINGS=["startDate","endDate","fullTimeWeeklyHours","dayStart","dayEnd","nightStart","nightEnd","normalStart","normalEnd","fullCycle","boundaryConfirmed","availabilityConfirmed","budgetsConfirmed","holidaysConfirmed","fillNormalDays","referenceConfirmed"];
export const OOH_RULE="Minimum one SHO and one registrar before 08:00 and after 17:00 on ordinary weekdays, and throughout Saturdays, Sundays and England/Wales bank holidays.";