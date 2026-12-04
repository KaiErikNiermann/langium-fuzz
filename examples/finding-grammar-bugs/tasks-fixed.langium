grammar Tasks

entry Model: (tasks+=Task)*;

Task: 'task' name=ID ('needs' needs+=[Task:ID] (',' needs+=[Task:ID])*)? '{' (steps+=Step)* '}';

Step: Run | Set;

// A command and its arguments, ended by a semicolon so that an argument cannot be read as the next step.
Run: 'run' command=STRING (args+=ID)* ';';

// A variable for the following steps.
Set: variable=ID '=' value=Value ';';

Value returns string: STRING | INT;

hidden terminal WS: /\s+/;
terminal ID: /[_a-zA-Z][\w_]*/;
terminal INT returns number: /[0-9]+/;
terminal STRING: /"[^"]*"/;
hidden terminal SL_COMMENT: /#[^\n\r]*/;
